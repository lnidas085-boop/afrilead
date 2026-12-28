import { lookup } from "node:dns/promises";
import { isIP } from "node:net";
import { z } from "zod";
import { AiError, createJsonCompletion, parseJsonLoose, type ProviderMessage } from "./ai";
import { isValidEmail } from "./links";
import type { WebsiteImportFields } from "./types";

/**
 * Import de la fiche entreprise depuis un site web.
 * - Aucun Firecrawl, aucun crédit d'enrichissement.
 * - Le HTML est lu directement côté serveur (protection SSRF, timeout, taille max).
 * - Un seul appel IA optionnel structure les informations trouvées ; en cas d'échec,
 *   les champs extraits localement servent de repli.
 */

export class WebsiteImportError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "WebsiteImportError";
    this.status = status;
  }
}

const MAX_HTML_BYTES = 1_500_000;
const MAX_REDIRECTS = 4;
const FETCH_TIMEOUT_MS = 12_000;
const MAX_PAGES = 2;
const MAX_AI_INPUT_CHARS = 6_000;
const RATE_LIMIT_MAX = 5;
const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000;
const SAME_URL_COOLDOWN_MS = 3 * 60 * 1000;

const USER_AGENT =
  "Mozilla/5.0 (compatible; AfriLeadBot/1.0; +https://afrilead-ten.vercel.app) AppleWebKit/537.36";

/* ------------------------------- Rate limiting ------------------------------ */

type RateBucket = { attempts: number[]; urls: Map<string, number> };

const rateLimitGlobal = globalThis as unknown as {
  __afrileadWebsiteImportRate?: Map<string, RateBucket>;
};

function rateBuckets(): Map<string, RateBucket> {
  if (!rateLimitGlobal.__afrileadWebsiteImportRate) {
    rateLimitGlobal.__afrileadWebsiteImportRate = new Map();
  }
  return rateLimitGlobal.__afrileadWebsiteImportRate;
}

/** Limite à 5 analyses par heure et par utilisateur, avec un délai de 3 min par URL identique. */
export function enforceWebsiteImportRateLimit(userId: string, urlHref: string): void {
  const now = Date.now();
  const buckets = rateBuckets();
  let bucket = buckets.get(userId);
  if (!bucket) {
    bucket = { attempts: [], urls: new Map() };
    buckets.set(userId, bucket);
  }
  bucket.attempts = bucket.attempts.filter((at) => now - at < RATE_LIMIT_WINDOW_MS);
  for (const [key, at] of bucket.urls) {
    if (now - at >= SAME_URL_COOLDOWN_MS) bucket.urls.delete(key);
  }
  if (bucket.attempts.length >= RATE_LIMIT_MAX) {
    throw new WebsiteImportError(
      "Trop d'analyses de sites en peu de temps (5 par heure maximum). Réessayez dans un moment.",
      429,
    );
  }
  const lastSameUrl = bucket.urls.get(urlHref);
  if (lastSameUrl !== undefined && now - lastSameUrl < SAME_URL_COOLDOWN_MS) {
    const waitSeconds = Math.ceil((SAME_URL_COOLDOWN_MS - (now - lastSameUrl)) / 1000);
    throw new WebsiteImportError(
      `Ce site vient déjà d'être analysé. Patientez ${waitSeconds} seconde(s) avant de relancer l'analyse.`,
      429,
    );
  }
  bucket.attempts.push(now);
  bucket.urls.set(urlHref, now);
  // Nettoyage opportuniste des comptes inactifs pour éviter une croissance illimitée.
  if (buckets.size > 200) {
    for (const [key, value] of buckets) {
      if (value.attempts.every((at) => now - at >= RATE_LIMIT_WINDOW_MS) && value.urls.size === 0) {
        buckets.delete(key);
      }
    }
  }
}

/* ------------------------------ URL & réseau ------------------------------- */

export function normalizeWebsiteUrl(raw: string): URL {
  const input = (raw ?? "").trim();
  if (!input) throw new WebsiteImportError("Renseignez l'adresse du site web.");
  if (input.length > 500) throw new WebsiteImportError("Adresse web trop longue.");

  let candidate = input;
  if (!/^[a-z][a-z0-9+.-]*:\/\//i.test(candidate)) candidate = `https://${candidate}`;

  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    throw new WebsiteImportError("Adresse web invalide. Exemple attendu : https://www.mon-entreprise.fr");
  }

  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new WebsiteImportError("Seules les adresses http et https sont acceptées.");
  }
  if (url.username || url.password) {
    throw new WebsiteImportError("Les adresses contenant un identifiant ou un mot de passe ne sont pas acceptées.");
  }
  if (url.port && url.port !== "80" && url.port !== "443") {
    throw new WebsiteImportError("Seuls les ports web standards (80 et 443) sont acceptés.");
  }

  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (!host) throw new WebsiteImportError("Adresse web invalide.");
  if (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  ) {
    throw new WebsiteImportError("Les adresses locales ou internes ne sont pas autorisées.");
  }
  if (isIP(host) === 0 && !host.includes(".")) {
    throw new WebsiteImportError("Adresse web invalide : un nom de domaine complet est attendu.");
  }

  url.hash = "";
  return url;
}

function isBlockedIpv4(ip: string): boolean {
  const parts = ip.split(".").map((part) => Number(part));
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  return (
    a === 0 || // 0.0.0.0/8
    a === 10 || // 10.0.0.0/8
    a === 127 || // 127.0.0.0/8
    a >= 224 || // multicast + réservé
    (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 (CGNAT)
    (a === 169 && b === 254) || // 169.254.0.0/16 (link-local / métadonnées cloud)
    (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12
    (a === 192 && b === 0 && (c === 0 || c === 2)) || // 192.0.0.0/24, 192.0.2.0/24
    (a === 192 && b === 88 && c === 99) || // 192.88.99.0/24
    (a === 192 && b === 168) || // 192.168.0.0/16
    (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15
    (a === 198 && b === 51 && c === 100) || // 198.51.100.0/24
    (a === 203 && b === 0 && c === 113) // 203.0.113.0/24
  );
}

function ipv6Hextets(ip: string): number[] | null {
  let address = ip.split("%")[0].trim().toLowerCase();
  if (!address) return null;

  // Convertit un suffixe IPv4 éventuel (ex. ::ffff:127.0.0.1) en deux hextets.
  const lastColon = address.lastIndexOf(":");
  const tail = lastColon >= 0 ? address.slice(lastColon + 1) : "";
  if (tail.includes(".")) {
    if (isIP(tail) !== 4) return null;
    const [a, b, c, d] = tail.split(".").map((part) => Number(part));
    address =
      address.slice(0, lastColon + 1) +
      ((a << 8) | b).toString(16) +
      ":" +
      ((c << 8) | d).toString(16);
  }

  const doubleColonParts = address.split("::");
  if (doubleColonParts.length > 2) return null;

  let groups: string[];
  if (doubleColonParts.length === 2) {
    const left = doubleColonParts[0] ? doubleColonParts[0].split(":") : [];
    const right = doubleColonParts[1] ? doubleColonParts[1].split(":") : [];
    const missing = 8 - left.length - right.length;
    if (missing < 1) return null;
    groups = [...left, ...Array<string>(missing).fill("0"), ...right];
  } else {
    groups = address.split(":");
    if (groups.length !== 8) return null;
  }

  const hextets = groups.map((group) => (/^[0-9a-f]{1,4}$/.test(group) ? parseInt(group, 16) : NaN));
  return hextets.some((value) => Number.isNaN(value)) ? null : hextets;
}

function embeddedIpv4FromHextets(high: number, low: number): string {
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
}

function isBlockedIpv6(ip: string): boolean {
  const h = ipv6Hextets(ip);
  if (!h) return true;

  const allZeroPrefix = (count: number) => h.slice(0, count).every((value) => value === 0);

  // :: (non spécifiée) et ::1 (loopback)
  if (allZeroPrefix(8)) return true;
  if (allZeroPrefix(7) && h[7] === 1) return true;
  // fc00::/7 (unique local), fe80::/10 (link-local), ff00::/8 (multicast)
  if ((h[0] & 0xfe00) === 0xfc00) return true;
  if ((h[0] & 0xffc0) === 0xfe80) return true;
  if ((h[0] & 0xff00) === 0xff00) return true;
  // 2001:db8::/32 (documentation)
  if (h[0] === 0x2001 && h[1] === 0x0db8) return true;
  // ::ffff:0:0/96 (IPv4 mappée)
  if (allZeroPrefix(5) && h[5] === 0xffff) {
    return isBlockedIpv4(embeddedIpv4FromHextets(h[6], h[7]));
  }
  // 64:ff9b::/96 (NAT64)
  if (h[0] === 0x0064 && h[1] === 0xff9b && h.slice(2, 6).every((value) => value === 0)) {
    return isBlockedIpv4(embeddedIpv4FromHextets(h[6], h[7]));
  }
  // 2001::/32 (Teredo) et 2002::/16 (6to4) : exposent une IPv4 encapsulée.
  if (h[0] === 0x2001 && h[1] === 0x0000) return true;
  return false;
}

async function assertPublicUrl(url: URL): Promise<void> {
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  const ipVersion = isIP(host);
  if (ipVersion === 4) {
    if (isBlockedIpv4(host)) throw new WebsiteImportError("Les adresses locales ou internes ne sont pas autorisées.");
    return;
  }
  if (ipVersion === 6) {
    if (isBlockedIpv6(host)) throw new WebsiteImportError("Les adresses locales ou internes ne sont pas autorisées.");
    return;
  }

  let addresses: Array<{ address: string; family: number }>;
  try {
    addresses = await lookup(host, { all: true, verbatim: true });
  } catch {
    throw new WebsiteImportError("Impossible de trouver ce site web. Vérifiez l'adresse.", 422);
  }
  if (addresses.length === 0) {
    throw new WebsiteImportError("Impossible de trouver ce site web. Vérifiez l'adresse.", 422);
  }
  for (const entry of addresses) {
    const blocked =
      entry.family === 6 ? isBlockedIpv6(entry.address) : isBlockedIpv4(entry.address);
    if (blocked) {
      throw new WebsiteImportError("Les adresses locales ou internes ne sont pas autorisées.");
    }
  }
}

/* --------------------------------- Fetch ----------------------------------- */

async function readLimitedText(response: Response, maxBytes: number): Promise<string> {
  const reader = response.body?.getReader();
  if (!reader) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    if (buffer.byteLength > maxBytes) {
      throw new WebsiteImportError("Le site est trop volumineux pour être analysé.", 422);
    }
    return new TextDecoder("utf-8").decode(buffer);
  }

  let total = 0;
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      throw new WebsiteImportError("Le site est trop volumineux pour être analysé.", 422);
    }
    chunks.push(value);
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder("utf-8").decode(merged);
}

async function fetchHtmlPage(start: URL, redirectCount = 0): Promise<{ url: URL; html: string }> {
  await assertPublicUrl(start);

  let response: Response;
  try {
    response = await fetch(start, {
      method: "GET",
      redirect: "manual",
      headers: {
        "User-Agent": USER_AGENT,
        Accept: "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5",
        "Accept-Language": "fr-FR,fr;q=0.9,en;q=0.6",
      },
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new WebsiteImportError("Le site met trop de temps à répondre (12 secondes maximum).", 422);
    }
    throw new WebsiteImportError(
      "Impossible de joindre ce site web. Vérifiez l'adresse ou réessayez dans un instant.",
      422,
    );
  }

  if ([301, 302, 303, 307, 308].includes(response.status)) {
    const location = response.headers.get("location");
    if (!location) throw new WebsiteImportError("Le site a renvoyé une redirection invalide.", 422);
    if (redirectCount >= MAX_REDIRECTS) {
      throw new WebsiteImportError("Le site effectue trop de redirections.", 422);
    }
    let next: URL;
    try {
      next = normalizeWebsiteUrl(new URL(location, start).href);
    } catch (error) {
      if (error instanceof WebsiteImportError) throw error;
      throw new WebsiteImportError("Le site a renvoyé une redirection invalide.", 422);
    }
    return fetchHtmlPage(next, redirectCount + 1);
  }

  if (!response.ok) {
    throw new WebsiteImportError(
      `Le site a répondu avec une erreur (HTTP ${response.status}). Vérifiez l'adresse.`,
      422,
    );
  }

  const contentType = (response.headers.get("content-type") ?? "").toLowerCase();
  if (contentType && !contentType.includes("text/html") && !contentType.includes("application/xhtml+xml")) {
    throw new WebsiteImportError("Cette adresse ne renvoie pas une page HTML exploitable.", 422);
  }

  const html = await readLimitedText(response, MAX_HTML_BYTES);
  return { url: start, html };
}

/* --------------------------- Extraction locale HTML ------------------------ */

const NAMED_ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  ndash: "–",
  mdash: "—",
  rsquo: "’",
  lsquo: "‘",
  rdquo: "”",
  ldquo: "“",
  hellip: "…",
  eacute: "é",
  egrave: "è",
  ecirc: "ê",
  agrave: "à",
  acirc: "â",
  ccedil: "ç",
  ugrave: "ù",
  ucirc: "û",
  ocirc: "ô",
  icirc: "î",
  iuml: "ï",
  euml: "ë",
  euro: "€",
  copy: "©",
  reg: "®",
  trade: "™",
  times: "×",
  middot: "·",
  bull: "•",
  laquo: "«",
  raquo: "»",
  deg: "°",
  plusmn: "±",
};

function decodeEntities(input: string): string {
  return input.replace(/&(#x?[0-9a-f]+|[a-z][a-z0-9]+);/gi, (match, entity: string) => {
    if (entity[0] === "#") {
      const hex = entity[1]?.toLowerCase() === "x";
      const code = Number.parseInt(entity.slice(hex ? 2 : 1), hex ? 16 : 10);
      if (!Number.isFinite(code) || code <= 0 || code > 0x10ffff) return match;
      try {
        return String.fromCodePoint(code);
      } catch {
        return match;
      }
    }
    return NAMED_ENTITIES[entity.toLowerCase()] ?? match;
  });
}

function stripTagsToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(?:br|\/p|\/div|\/li|\/h[1-6]|\/section|\/article|\/tr|\/td|\/th)\b[^>]*>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/\s*\n\s*/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function htmlToVisibleText(html: string): string {
  const withoutNoise = html
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(
      /<(script|style|noscript|svg|template|iframe|canvas|nav)\b[^>]*>[\s\S]*?<\/\1\s*>/gi,
      " ",
    );
  return stripTagsToText(withoutNoise);
}

function getAttr(tag: string, name: string): string {
  const pattern = new RegExp(
    `\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s"'=<>` + "`" + `]+))`,
    "i",
  );
  const match = tag.match(pattern);
  return match ? (match[1] ?? match[2] ?? match[3] ?? "") : "";
}

function parseMetaTags(html: string): Record<string, string> {
  const map: Record<string, string> = {};
  const tags = html.match(/<meta\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    const key = (
      getAttr(tag, "property") ||
      getAttr(tag, "name") ||
      getAttr(tag, "itemprop") ||
      ""
    )
      .trim()
      .toLowerCase();
    const content = getAttr(tag, "content");
    if (key && content && !(key in map)) {
      map[key] = decodeEntities(content).replace(/\s+/g, " ").trim();
    }
  }
  return map;
}

function extractTitle(html: string): string {
  const match = html.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i);
  return match ? stripTagsToText(match[1]).replace(/\s+/g, " ").slice(0, 300) : "";
}

function asStringList(value: unknown): string[] {
  if (typeof value === "string") return value.trim() ? [value.trim()] : [];
  if (Array.isArray(value)) return value.flatMap(asStringList);
  return [];
}

function jsonLdTypes(node: Record<string, unknown>): string[] {
  return asStringList(node["@type"]);
}

function jsonLdZone(address: unknown): string {
  const pieces: string[] = [];
  const add = (value: unknown) => {
    if (typeof value === "string") {
      const text = value.trim();
      if (text && !pieces.includes(text)) pieces.push(text);
    } else if (Array.isArray(value)) {
      value.forEach(add);
    } else if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      add(obj.name);
    }
  };

  const visit = (value: unknown) => {
    if (Array.isArray(value)) {
      value.forEach(visit);
      return;
    }
    if (typeof value === "string") {
      add(value);
      return;
    }
    if (!value || typeof value !== "object") return;
    const obj = value as Record<string, unknown>;
    add(obj.addressLocality);
    add(obj.addressRegion);
    add(obj.addressCountry);
    add(obj.locality);
    add(obj.region);
  };

  visit(address);
  return pieces.join(", ").slice(0, 300);
}

type JsonLdInfo = {
  names: string[];
  descriptions: string[];
  emails: string[];
  phones: string[];
  zones: string[];
};

function extractJsonLd(html: string): JsonLdInfo {
  const info: JsonLdInfo = { names: [], descriptions: [], emails: [], phones: [], zones: [] };
  const nodes: Record<string, unknown>[] = [];
  const blocks = html.matchAll(
    /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi,
  );

  const visit = (value: unknown, depth: number) => {
    if (depth > 6 || value === null || value === undefined) return;
    if (Array.isArray(value)) {
      value.forEach((item) => visit(item, depth + 1));
      return;
    }
    if (typeof value !== "object") return;
    const obj = value as Record<string, unknown>;
    nodes.push(obj);
    if (obj["@graph"]) visit(obj["@graph"], depth + 1);
  };

  for (const block of blocks) {
    try {
      visit(JSON.parse(block[1].trim()), 0);
    } catch {
      // JSON-LD mal formé : ignoré, le reste du HTML suffit.
    }
  }

  const score = (node: Record<string, unknown>): number => {
    const types = jsonLdTypes(node).map((type) => type.toLowerCase());
    if (types.some((type) => /person|breadcrumb|website/.test(type))) {
      return types.some((type) => /website/.test(type)) ? 1 : 0;
    }
    if (
      types.some((type) =>
        /organization|business|corporation|agency|company|store|restaurant|hotel|school|clinic|shop|service/.test(
          type,
        ),
      )
    ) {
      return 2;
    }
    return 1;
  };

  const sorted = [...nodes].sort((a, b) => score(b) - score(a));
  for (const node of sorted) {
    if (score(node) === 0) continue;
    for (const field of ["name", "legalName"]) {
      for (const value of asStringList(node[field])) {
        if (!info.names.includes(value)) info.names.push(value);
      }
    }
    for (const value of asStringList(node.description)) {
      if (value.length >= 10 && !info.descriptions.includes(value)) info.descriptions.push(value);
    }
    for (const value of asStringList(node.email)) {
      if (!info.emails.includes(value)) info.emails.push(value);
    }
    for (const field of ["telephone", "faxNumber"]) {
      if (field === "faxNumber") continue;
      for (const value of asStringList(node[field])) {
        if (!info.phones.includes(value)) info.phones.push(value);
      }
    }
    const addressZone = jsonLdZone(node.address);
    if (addressZone && !info.zones.includes(addressZone)) info.zones.push(addressZone);
    const areaZone = jsonLdZone(node.areaServed);
    if (areaZone && !info.zones.includes(areaZone)) info.zones.push(areaZone);
  }

  return info;
}

function extractHeadings(html: string): string[] {
  const headings: string[] = [];
  const pattern = /<h([1-3])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) && headings.length < 18) {
    const text = stripTagsToText(match[2]).replace(/\s+/g, " ").trim();
    if (text.length >= 2 && text.length <= 160 && !headings.includes(text)) headings.push(text);
  }
  return headings;
}

function extractBullets(html: string): string[] {
  const bullets: string[] = [];
  const pattern = /<li\b[^>]*>([\s\S]*?)<\/li\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(html)) && bullets.length < 14) {
    const text = stripTagsToText(match[1]).replace(/\s+/g, " ").trim();
    if (text.length >= 3 && text.length <= 180 && !bullets.includes(text)) bullets.push(text);
  }
  return bullets;
}

function normalizeFoundEmail(value: string): string {
  const text = decodeEntities(value).replace(/^mailto:/i, "").split("?")[0].trim();
  const match = text.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  if (!match) return "";
  const email = match[0].toLowerCase();
  if (!isValidEmail(email)) return "";
  const domain = email.split("@")[1] ?? "";
  if (
    /\.(png|jpe?g|gif|webp|svg|ico|css|js)$/i.test(email) ||
    /(^|\.)(example\.(com|org|net)|sentry\.io|wixpress\.com|domain\.com)$/i.test(domain)
  ) {
    return "";
  }
  return email.slice(0, 254);
}

function extractEmails(html: string, visibleText: string): string[] {
  const found: string[] = [];
  const add = (value: string) => {
    const email = normalizeFoundEmail(value);
    if (email && !found.includes(email)) found.push(email);
  };

  const linkPattern = /href\s*=\s*["'](mailto:[^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = linkPattern.exec(html))) add(match[1]);

  const textPattern = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
  while ((match = textPattern.exec(visibleText))) add(match[0]);
  return found;
}

function normalizeFoundPhone(value: string): string {
  const decoded = decodeEntities(value).replace(/^tel:/i, "").trim();
  const cleaned = decoded
    .replace(/[^\d+().\s-]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const digits = cleaned.replace(/\D/g, "");
  if (digits.length < 8 || digits.length > 16) return "";
  return cleaned.slice(0, 50);
}

function extractPhones(html: string, visibleText: string): string[] {
  const found: string[] = [];
  const add = (value: string) => {
    const phone = normalizeFoundPhone(value);
    if (phone && !found.includes(phone)) found.push(phone);
  };

  const linkPattern = /href\s*=\s*["'](tel:[^"']+)["']/gi;
  let match: RegExpExecArray | null;
  while ((match = linkPattern.exec(html))) add(match[1]);

  const textPattern =
    /(?:\+|00)\d{1,3}[\s().-]?(?:\d[\s().-]?){6,14}\d|\b0\d(?:[\s.-]?\d{2}){4}\b/g;
  while ((match = textPattern.exec(visibleText))) add(match[0]);
  return found;
}

function extractContactLinks(html: string, baseUrl: URL): string[] {
  const scored: Array<{ url: string; score: number }> = [];
  const anchorPattern = /<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi;
  let match: RegExpExecArray | null;
  while ((match = anchorPattern.exec(html))) {
    const href = decodeEntities(getAttr(match[1], "href")).trim();
    if (!href || /^(mailto:|tel:|javascript:|#)/i.test(href)) continue;
    const text = stripTagsToText(match[2]).toLowerCase();
    const haystack = `${href} ${text}`.toLowerCase();
    let score = 0;
    if (/(contact|contactez|nous-joindre|joindre)/.test(haystack)) score = 2;
    else if (/(à-propos|a-propos|about|qui-sommes|qui sommes)/.test(haystack)) score = 1;
    if (score === 0) continue;
    try {
      const resolved = new URL(href, baseUrl);
      if (resolved.protocol !== "http:" && resolved.protocol !== "https:") continue;
      if (resolved.origin !== baseUrl.origin) continue;
      resolved.hash = "";
      if (resolved.href === baseUrl.href) continue;
      if (!scored.some((entry) => entry.url === resolved.href)) {
        scored.push({ url: resolved.href, score });
      }
    } catch {
      // Lien invalide : ignoré.
    }
  }
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 2).map((entry) => entry.url);
}

function clipText(value: string, max: number): string {
  const normalized = value.replace(/\r\n/g, "\n").replace(/[ \t]+/g, " ").trim();
  if (normalized.length <= max) return normalized;
  return normalized.slice(0, max).trimEnd();
}

function firstSentence(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) return "";
  const sentence = clean.split(/(?<=[.!?])\s+/)[0] ?? clean;
  return clipText(sentence, max);
}

type PageExtraction = {
  url: string;
  title: string;
  description: string;
  headings: string[];
  bullets: string[];
  text: string;
  fields: WebsiteImportFields;
  contactLinks: string[];
};

function emptyFields(website: string): WebsiteImportFields {
  return {
    companyName: "",
    activity: "",
    offer: "",
    valueProps: "",
    zone: "",
    website,
    email: "",
    phone: "",
  };
}

function extractPage(html: string, pageUrl: URL, website: string): PageExtraction {
  const meta = parseMetaTags(html);
  const title = extractTitle(html);
  const jsonLd = extractJsonLd(html);
  const visibleText = htmlToVisibleText(html);
  const headings = extractHeadings(html);
  const bullets = extractBullets(html);

  const description =
    meta["description"] ||
    meta["og:description"] ||
    meta["twitter:description"] ||
    jsonLd.descriptions[0] ||
    "";
  const emails = [...extractEmails(html, visibleText)];
  for (const value of jsonLd.emails) {
    const email = normalizeFoundEmail(value);
    if (email && !emails.includes(email)) emails.unshift(email);
  }
  const phones = extractPhones(html, visibleText);
  for (const value of jsonLd.phones) {
    const phone = normalizeFoundPhone(value);
    if (phone && !phones.includes(phone)) phones.unshift(phone);
  }

  const companyName = clipText(
    jsonLd.names[0] ||
      meta["og:site_name"] ||
      meta["application-name"] ||
      title ||
      new URL(pageUrl).hostname.replace(/^www\./i, ""),
    200,
  );

  const activity = clipText(
    jsonLd.descriptions[1] && !description ? jsonLd.descriptions[1] : firstSentence(description, 300),
    300,
  );

  const offerParts: string[] = [];
  if (description) offerParts.push(description);
  for (const bullet of bullets.slice(0, 8)) {
    if (!offerParts.includes(bullet)) offerParts.push(bullet);
  }
  if (offerParts.length === 0) {
    offerParts.push(visibleText.slice(0, 1200));
  }
  const offer = clipText(offerParts.filter(Boolean).join("\n"), 4000);

  const valueParts: string[] = [];
  for (const heading of headings.slice(0, 10)) {
    if (heading !== companyName && !valueParts.includes(heading)) valueParts.push(`- ${heading}`);
  }
  for (const bullet of bullets.slice(0, 10)) {
    const line = `- ${bullet}`;
    if (!valueParts.includes(line)) valueParts.push(line);
  }
  const valueProps = clipText(valueParts.join("\n"), 4000);

  const zone = clipText(
    jsonLd.zones[0] ||
      [meta["og:locality"], meta["og:region"], meta["og:country-name"]].filter(Boolean).join(", "),
    300,
  );

  const fields = emptyFields(website);
  fields.companyName = companyName;
  fields.activity = activity;
  fields.offer = offer;
  fields.valueProps = valueProps;
  fields.zone = zone;
  fields.email = emails[0] ?? "";
  fields.phone = phones[0] ?? "";

  return {
    url: pageUrl.href,
    title,
    description,
    headings,
    bullets,
    text: visibleText,
    fields,
    contactLinks: extractContactLinks(html, pageUrl),
  };
}

/* ------------------------------ Appel IA ----------------------------------- */

const looseText = z
  .union([
    z.string(),
    z.number(),
    z.array(z.union([z.string(), z.number()])),
    z.null(),
    z.undefined(),
  ])
  .transform((value) => {
    if (typeof value === "string") return value;
    if (typeof value === "number") return String(value);
    if (Array.isArray(value)) return value.map((item) => String(item)).filter(Boolean).join("\n");
    return "";
  });

const aiFieldsSchema = z.object({
  companyName: looseText,
  activity: looseText,
  offer: looseText,
  valueProps: looseText,
  zone: looseText,
  email: looseText,
  phone: looseText,
});

const WEBSITE_AI_PROMPT = `Tu remplis la fiche d'une entreprise à partir du contenu public de son site web.

Règles absolues :
- Utilise uniquement les informations présentes dans le contenu fourni. N'invente aucun nom, chiffre, client, prix, label, délai, adresse, e-mail ou téléphone.
- Si une information est absente ou incertaine, renvoie une chaîne vide pour le champ concerné.
- Ne déduis pas un secteur, une offre ou une zone qui ne seraient pas explicitement mentionnés.
- Recopie les e-mails et téléphones tels qu'ils figurent sur le site (téléphone au format lisible).
- Rédige en français si le contenu est en français ; sinon conserve la langue principale du site.
- Réponds uniquement par un objet JSON valide, sans texte autour ni balises Markdown.

Format JSON attendu :
{
  "companyName": "nom officiel de l'entreprise (200 caractères max)",
  "activity": "secteur d'activité en une courte phrase (300 caractères max)",
  "offer": "produits et services concrets avec les modalités mentionnées, en puces ou phrases courtes (1500 caractères max)",
  "valueProps": "arguments vérifiables présents sur le site : ancienneté, chiffres, labels, garanties, différenciateurs (1500 caractères max)",
  "zone": "villes, régions ou pays desservis si mentionnés (300 caractères max)",
  "email": "e-mail de contact principal, ou chaîne vide",
  "phone": "téléphone principal, ou chaîne vide"
}`;

function cleanEmail(value: string): string {
  const match = value.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? normalizeFoundEmail(match[0]) : "";
}

function cleanPhone(value: string): string {
  const normalized = normalizeFoundPhone(value);
  return normalized;
}

function mergeWithLocal(
  raw: Partial<Record<keyof WebsiteImportFields, string>>,
  local: WebsiteImportFields,
): WebsiteImportFields {
  return {
    companyName: clipText(raw.companyName ?? "", 200) || local.companyName,
    activity: clipText(raw.activity ?? "", 300) || local.activity,
    offer: clipText(raw.offer ?? "", 4000) || local.offer,
    valueProps: clipText(raw.valueProps ?? "", 4000) || local.valueProps,
    zone: clipText(raw.zone ?? "", 300) || local.zone,
    website: local.website,
    email: cleanEmail(raw.email ?? "") || local.email,
    phone: cleanPhone(raw.phone ?? "") || local.phone,
  };
}

/* ------------------------------- API publique ------------------------------ */

export type FetchedWebsite = {
  url: string;
  local: WebsiteImportFields;
  aiText: string;
  hasUsableContent: boolean;
};

/** Indique si au moins un champ autre que l'URL a été détecté. */
export function hasImportableFields(fields: WebsiteImportFields): boolean {
  return Boolean(
    fields.companyName.trim() ||
      fields.activity.trim() ||
      fields.offer.trim() ||
      fields.valueProps.trim() ||
      fields.zone.trim() ||
      fields.email.trim() ||
      fields.phone.trim(),
  );
}

function buildAiInput(pages: PageExtraction[], website: string): string {
  const parts: string[] = [`Site web : ${website}`];
  pages.forEach((page, index) => {
    parts.push(`\n[Page ${index + 1} — ${page.url}]`);
    if (page.title) parts.push(`Titre : ${page.title}`);
    if (page.description) parts.push(`Description : ${page.description}`);
    if (page.headings.length > 0) {
      parts.push(`Titres de section : ${page.headings.slice(0, 12).join(" | ")}`);
    }
    if (page.bullets.length > 0) {
      parts.push(`Éléments de liste : ${page.bullets.slice(0, 10).join(" | ")}`);
    }
    if (page.text) parts.push(`Contenu texte :\n${page.text.slice(0, 4500)}`);
  });
  return parts.join("\n").slice(0, MAX_AI_INPUT_CHARS);
}

/** Récupère la page d'accueil (et éventuellement une page contact) et extrait les champs fiables. */
export async function fetchWebsiteForImport(url: URL): Promise<FetchedWebsite> {
  const home = await fetchHtmlPage(url);
  const homePage = extractPage(home.html, home.url, home.url.href);
  const pages: PageExtraction[] = [homePage];

  const local: WebsiteImportFields = { ...homePage.fields };
  if (!local.email || !local.phone) {
    const contactUrlHref = homePage.contactLinks[0] ?? new URL("/contact", home.url.origin).href;
    try {
      const contactUrl = normalizeWebsiteUrl(contactUrlHref);
      const contact = await fetchHtmlPage(contactUrl);
      const contactPage = extractPage(contact.html, contact.url, home.url.href);
      pages.push(contactPage);
      if (!local.email && contactPage.fields.email) local.email = contactPage.fields.email;
      if (!local.phone && contactPage.fields.phone) local.phone = contactPage.fields.phone;
      if (!local.zone && contactPage.fields.zone) local.zone = contactPage.fields.zone;
    } catch {
      // Page contact indisponible : on continue avec la page d'accueil uniquement.
    }
  }

  local.website = home.url.href;
  const totalVisibleText = pages.reduce((sum, page) => sum + page.text.length, 0);
  const localFieldCount = [
    local.companyName,
    local.activity,
    local.offer,
    local.valueProps,
    local.zone,
    local.email,
    local.phone,
  ].filter((value) => value.trim().length > 0).length;
  const hasUsableContent = totalVisibleText >= 120 || localFieldCount >= 2;

  return {
    url: home.url.href,
    local,
    aiText: buildAiInput(pages, home.url.href),
    hasUsableContent,
  };
}

/** Structure les informations du site avec un seul appel IA. Lève AiError en cas d'échec. */
export async function extractWebsiteFieldsWithAi(site: FetchedWebsite): Promise<WebsiteImportFields> {
  const messages: ProviderMessage[] = [
    { role: "system", content: WEBSITE_AI_PROMPT },
    {
      role: "user",
      content: `Analyse ce site web et remplis la fiche entreprise au format JSON demandé.\n\n${site.aiText}`,
    },
  ];

  const content = await createJsonCompletion(messages, { temperature: 0.1, timeoutMs: 60_000 });

  let parsed: unknown;
  try {
    parsed = parseJsonLoose(content);
  } catch {
    throw new AiError("La réponse de l'IA n'est pas exploitable (format inattendu).");
  }

  const root =
    parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
  const candidate =
    root.fields && typeof root.fields === "object" && !Array.isArray(root.fields)
      ? (root.fields as Record<string, unknown>)
      : root;
  const validated = aiFieldsSchema.safeParse(candidate);
  if (!validated.success) {
    throw new AiError("La réponse de l'IA est incomplète ou mal formée.");
  }

  return mergeWithLocal(validated.data, site.local);
}
