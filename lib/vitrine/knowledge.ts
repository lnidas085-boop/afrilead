import { inflateRawSync } from "node:zlib";
import { extractText as extractPdfText } from "unpdf";
import { firecrawlScrape, isFirecrawlConfigured } from "../firecrawl";
import type { Profile } from "../types";
import type { RetrievalChunk } from "./repo";
import type { VitrineService } from "./types";

const MAX_TEXT_CHARS = 80_000;
const MAX_CHUNKS = 80;
const CHUNK_SIZE = 1_100;
const CHUNK_OVERLAP = 120;

function decodeEntities(value: string): string {
  return value
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">");
}

export function cleanHtmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
      .replace(/<svg[\s\S]*?<\/svg>/gi, " ")
      .replace(/<\/(?:p|div|li|h[1-6]|tr|br)>/gi, "\n")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<[^>]+>/g, " "),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

function extractDocxXmlText(xml: string): string {
  return decodeEntities(
    xml
      .replace(/<w:tab[^>]*\/>/g, "\t")
      .replace(/<w:br[^>]*\/>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

export function extractDocxText(buffer: Buffer): string {
  // Lecture minimale d'une archive DOCX (ZIP) sans dépendance externe.
  const eocdSignature = 0x06054b50;
  let eocd = -1;
  for (let index = buffer.length - 22; index >= Math.max(0, buffer.length - 66_000); index -= 1) {
    if (buffer.readUInt32LE(index) === eocdSignature) {
      eocd = index;
      break;
    }
  }
  if (eocd < 0) throw new Error("Fichier DOCX illisible (archive ZIP invalide).");

  const centralEntries = buffer.readUInt16LE(eocd + 10);
  const centralOffset = buffer.readUInt32LE(eocd + 16);
  let cursor = centralOffset;

  for (let entry = 0; entry < centralEntries; entry += 1) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(cursor + 10);
    const compressedSize = buffer.readUInt32LE(cursor + 20);
    const nameLength = buffer.readUInt16LE(cursor + 28);
    const extraLength = buffer.readUInt16LE(cursor + 30);
    const commentLength = buffer.readUInt16LE(cursor + 32);
    const localOffset = buffer.readUInt32LE(cursor + 42);
    const name = buffer
      .subarray(cursor + 46, cursor + 46 + nameLength)
      .toString("utf8");
    cursor += 46 + nameLength + extraLength + commentLength;
    if (name !== "word/document.xml") continue;

    if (localOffset + 30 > buffer.length) break;
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const dataStart = localOffset + 30 + localNameLength + localExtraLength;
    const compressed = buffer.subarray(dataStart, dataStart + compressedSize);
    const xml = method === 8 ? inflateRawSync(compressed) : compressed;
    return extractDocxXmlText(xml.toString("utf8"));
  }
  throw new Error("Document Word sans contenu texte exploitable.");
}

export async function extractPdfDocument(buffer: Buffer): Promise<string> {
  const result = (await extractPdfText(new Uint8Array(buffer), { mergePages: true })) as unknown as {
    text?: string | string[];
  };
  const text = Array.isArray(result.text) ? result.text.join("\n") : result.text ?? "";
  return text.replace(/\s+/g, " ").trim();
}

export async function extractTextFromFile(
  filename: string,
  mime: string,
  buffer: Buffer,
): Promise<{ text: string; sourceType: "pdf" | "docx" | "txt" | "md" | "csv" | "json" }> {
  const lower = filename.toLowerCase();
  if (lower.endsWith(".pdf") || mime === "application/pdf") {
    return { text: await extractPdfDocument(buffer), sourceType: "pdf" };
  }
  if (
    lower.endsWith(".docx") ||
    mime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return { text: extractDocxText(buffer), sourceType: "docx" };
  }
  if (lower.endsWith(".json") || mime === "application/json") {
    let text = buffer.toString("utf8");
    try {
      text = JSON.stringify(JSON.parse(text), null, 2);
    } catch {
      // conserve le texte brut
    }
    return { text, sourceType: "json" };
  }
  if (lower.endsWith(".md")) return { text: buffer.toString("utf8"), sourceType: "md" };
  if (lower.endsWith(".csv")) return { text: buffer.toString("utf8"), sourceType: "csv" };
  if (lower.match(/\.(txt|text|log|xml|html?)$/) || mime.startsWith("text/")) {
    const raw = buffer.toString("utf8");
    const text = /<html|<body|<div/i.test(raw) ? cleanHtmlToText(raw) : raw;
    return { text, sourceType: "txt" };
  }
  throw new Error("Format non pris en charge. Utilisez PDF, DOCX, TXT, Markdown, CSV ou JSON.");
}

/** En dessous de ce seuil, on considère que le HTML statique n'a pas livré le vrai contenu (site JS). */
const MIN_STATIC_URL_TEXT_CHARS = 150;

function cleanMarkdownToText(markdown: string): string {
  return decodeEntities(
    markdown
      .replace(/```[\s\S]*?```/g, " ")
      .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/^\s{0,3}#{1,6}\s+/gm, "")
      .replace(/^\s{0,3}>\s?/gm, "")
      .replace(/(\*\*|__)(.*?)\1/g, "$2")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/^\s*\|.*\|\s*$/gm, (line) => line.replace(/\|/g, " "))
      .replace(/^\s*[-:|\s]+$/gm, ""),
  )
    .replace(/[ \t]+/g, " ")
    .replace(/\n\s*\n\s*\n+/g, "\n\n")
    .trim();
}

async function fetchStaticHtmlText(url: string): Promise<string> {
  const response = await fetch(url, {
    method: "GET",
    redirect: "follow",
    cache: "no-store",
    signal: AbortSignal.timeout(12_000),
    headers: {
      "User-Agent": "Mozilla/5.0 (compatible; AfriLeadVitrine/1.0)",
      Accept: "text/html,text/plain",
    },
  });
  if (!response.ok) throw new Error(`Le site a répondu HTTP ${response.status}.`);
  const raw = (await response.text()).slice(0, 400_000);
  return cleanHtmlToText(raw);
}

export async function fetchUrlContent(urlInput: string): Promise<string> {
  let url: URL;
  try {
    url = new URL(urlInput);
  } catch {
    throw new Error("Adresse de site invalide.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("Seules les adresses http(s) sont acceptées.");
  }

  let staticText = "";
  let staticError: string | null = null;
  try {
    staticText = await fetchStaticHtmlText(url.toString());
  } catch (error) {
    staticError = error instanceof Error ? error.message : "Impossible de lire le site.";
  }
  if (staticText.length >= MIN_STATIC_URL_TEXT_CHARS) return staticText;

  // Le HTML statique est pauvre : le site est probablement rendu en JavaScript.
  // On bascule sur Firecrawl (rendu navigateur) si la clé est configurée.
  if (!isFirecrawlConfigured()) {
    throw new Error(
      "Le contenu de cette page n'a pas pu être extrait (site probablement rendu en JavaScript) et la lecture des pages dynamiques n'est pas configurée côté serveur.",
    );
  }
  try {
    const markdown = await firecrawlScrape(url.toString());
    const text = cleanMarkdownToText(markdown);
    if (text.length >= 40) return text;
    throw new Error("Le site ne contient pas assez de texte exploitable.");
  } catch (error) {
    const reason = error instanceof Error ? error.message : "Erreur inconnue.";
    throw new Error(
      `Impossible de lire le contenu de cette page (site probablement rendu en JavaScript).${staticError ? ` ${staticError}` : ""} ${reason}`.trim(),
    );
  }
}

export function normalizeDocumentText(text: string): string {
  return text
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
    .slice(0, MAX_TEXT_CHARS);
}

export function chunkDocumentText(text: string): string[] {
  const normalized = normalizeDocumentText(text);
  if (!normalized) return [];
  const chunks: string[] = [];
  let start = 0;
  while (start < normalized.length && chunks.length < MAX_CHUNKS) {
    let end = Math.min(normalized.length, start + CHUNK_SIZE);
    if (end < normalized.length) {
      const slice = normalized.slice(start, end);
      const breakAt = Math.max(
        slice.lastIndexOf("\n\n"),
        slice.lastIndexOf(". "),
        slice.lastIndexOf("! "),
        slice.lastIndexOf("? "),
      );
      if (breakAt > CHUNK_SIZE * 0.55) end = start + breakAt + 1;
    }
    const chunk = normalized.slice(start, end).trim();
    if (chunk.length >= 30) chunks.push(chunk);
    if (end >= normalized.length) break;
    start = Math.max(start + 1, end - CHUNK_OVERLAP);
  }
  return chunks;
}

/* ------------------------------ Retrieval ---------------------------------- */

const STOP_WORDS = new Set([
  "le", "la", "les", "un", "une", "des", "du", "de", "d", "et", "ou", "a", "au", "aux", "en",
  "dans", "sur", "pour", "par", "avec", "sans", "que", "qui", "quoi", "est", "sont", "ete",
  "être", "votre", "vous", "vos", "notre", "nous", "nos", "ce", "cette", "ces", "il", "elle",
  "ils", "elles", "je", "tu", "on", "se", "sa", "son", "ses", "mon", "ma", "mes", "plus",
  "moins", "tres", "bien", "comment", "pourquoi", "quand", "quel", "quelle", "quels", "quelles",
  "the", "and", "for", "with", "from", "this", "that", "what", "how",
]);

function tokenize(value: string): string[] {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .map((token) => token.trim())
    .filter((token) => token.length >= 2 && !STOP_WORDS.has(token));
}

const QUERY_EXPANSIONS: Record<string, string[]> = {
  payer: ["paiement", "mensualites", "acompte"],
  paiement: ["payer", "mensualites", "acompte"],
  paiements: ["paiement", "mensualites", "acompte"],
  plusieurs: ["mensualites", "paiement", "acompte"],
  fois: ["mensualites", "paiement", "acompte"],
  echeance: ["mensualites", "paiement"],
  echeances: ["mensualites", "paiement"],
  echelonner: ["mensualites", "paiement"],
  mensualite: ["paiement", "plusieurs"],
  mensualites: ["paiement", "plusieurs"],
  prix: ["tarif", "cout"],
  tarif: ["prix", "cout"],
  tarifs: ["prix", "cout"],
  cout: ["tarif", "prix"],
  combien: ["tarif", "prix"],
  inscrire: ["inscription", "dossier"],
  inscription: ["inscrire", "dossier", "acompte"],
  inscriptions: ["inscription", "dossier", "acompte"],
  prerequis: ["requis", "niveau"],
  condition: ["prerequis", "modalites"],
  conditions: ["prerequis", "modalites"],
  rembourser: ["remboursable", "annulation"],
  remboursement: ["remboursable", "annulation"],
  annuler: ["annulation", "report"],
  annulation: ["remboursable", "report"],
  horaires: ["horaire", "ouvert"],
  contacter: ["contact", "telephone"],
  diplome: ["attestation", "certificat"],
  certificat: ["attestation"],
  financement: ["finance", "cpf"],
  travail: ["emploi", "insertion"],
};

export type RetrievedPassage = {
  title: string;
  content: string;
  score: number;
};

export function rankChunks(question: string, chunks: RetrievalChunk[]): RetrievedPassage[] {
  const baseTokens = tokenize(question);
  const queryTokens = Array.from(
    new Set(baseTokens.flatMap((token) => [token, ...(QUERY_EXPANSIONS[token] ?? [])])),
  );
  if (queryTokens.length === 0 || chunks.length === 0) return [];
  const scored = chunks
    .map((chunk) => {
      const haystack = ` ${tokenize(`${chunk.title} ${chunk.content}`).join(" ")} `;
      let hits = 0;
      let exact = 0;
      for (const token of queryTokens) {
        if (haystack.includes(` ${token}`) || haystack.includes(`${token} `)) {
          hits += 1;
          exact += 1;
        } else if (token.length >= 5 && haystack.includes(token.slice(0, 5))) {
          hits += 0.5;
        }
      }
      const score = exact > 0 ? hits / queryTokens.length + exact * 0.1 : hits / queryTokens.length;
      return { title: chunk.title, content: chunk.content, score };
    })
    .filter((entry) => entry.score >= 0.18)
    .sort((a, b) => b.score - a.score);
  return scored.slice(0, 6);
}

function serviceToText(service: VitrineService): string {
  return [
    `Service : ${service.name}`,
    service.description ? `Description : ${service.description}` : "",
    service.price ? `Tarif indicatif : ${service.price}` : "",
    service.duration ? `Durée : ${service.duration}` : "",
  ]
    .filter(Boolean)
    .join("\n");
}

export function buildKnowledgeContext(
  profile: Profile,
  services: VitrineService[],
  passages: RetrievedPassage[],
): string {
  const parts: string[] = [];
  parts.push(
    [
      "ENTREPRISE",
      `Nom : ${profile.companyName || "Entreprise"}`,
      profile.activity ? `Activité : ${profile.activity}` : "",
      profile.offer ? `Offre : ${profile.offer}` : "",
      profile.valueProps ? `Points forts : ${profile.valueProps}` : "",
      profile.zone ? `Zone : ${profile.zone}` : "",
      profile.website ? `Site : ${profile.website}` : "",
      profile.email ? `Email : ${profile.email}` : "",
      profile.phone ? `Téléphone : ${profile.phone}` : "",
    ]
      .filter(Boolean)
      .join("\n"),
  );
  if (services.length > 0) {
    parts.push(`SERVICES\n${services.map(serviceToText).join("\n\n")}`);
  }
  if (passages.length > 0) {
    parts.push(
      `EXTRAITS DOCUMENTAIRES\n${passages
        .map(
          (passage, index) =>
            `[Source ${index + 1} : ${passage.title}]\n${passage.content}`,
        )
        .join("\n\n")}`,
    );
  }
  return parts.join("\n\n---\n\n");
}
