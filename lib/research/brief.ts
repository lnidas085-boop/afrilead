import { z } from "zod";
import {
  RESEARCH_SOURCES,
  RESEARCH_SOURCE_LABELS,
  type Profile,
  type ResearchBrief,
  type ResearchReadiness,
  type ResearchSource,
} from "../types";

/**
 * Brief de recherche : schémas, valeurs par défaut, préparation et cadrage
 * déterministe (utilisé sans IA ou lorsque l'IA échoue).
 *
 * Ce module est volontairement pur (aucun accès serveur) pour être importable
 * aussi bien côté API que côté navigateur.
 */

export const RESEARCH_DEFAULT_MAX_RESULTS = 25;
export const RESEARCH_MAX_RESULTS_CAP = 100;

export const DEFAULT_RESEARCH_CRITERIA = [
  "Coordonnées directes (email ou téléphone)",
  "Site web ou page professionnelle active",
];

export function cleanText(value: unknown, maxLength: number): string {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, maxLength);
}

export function sanitizeStringList(items: unknown, maxItems: number, maxLength: number): string[] {
  if (!Array.isArray(items)) return [];
  const out: string[] = [];
  const seen = new Set<string>();
  for (const raw of items) {
    if (typeof raw !== "string") continue;
    const value = cleanText(raw, maxLength);
    if (!value) continue;
    const key = value.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(value);
    if (out.length >= maxItems) break;
  }
  return out;
}

export function sanitizeSources(value: unknown): ResearchSource[] {
  if (!Array.isArray(value)) return [];
  const out: ResearchSource[] = [];
  for (const raw of value) {
    if (typeof raw === "string" && (RESEARCH_SOURCES as readonly string[]).includes(raw)) {
      const source = raw as ResearchSource;
      if (!out.includes(source)) out.push(source);
    }
  }
  return out;
}

export function clampMaxResults(value: unknown, fallback = RESEARCH_DEFAULT_MAX_RESULTS): number {
  const n =
    typeof value === "number"
      ? value
      : typeof value === "string"
        ? Number(value.replace(",", ".").trim())
        : Number.NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(RESEARCH_MAX_RESULTS_CAP, Math.max(1, Math.round(n)));
}

export const researchBriefSchema = z.object({
  sector: z.string().max(400).default("").transform((v) => cleanText(v, 200)),
  keywords: z
    .array(z.string().max(300))
    .max(30)
    .default([])
    .transform((v) => sanitizeStringList(v, 10, 120)),
  location: z.string().max(400).default("").transform((v) => cleanText(v, 150)),
  targetRoles: z
    .array(z.string().max(300))
    .max(30)
    .default([])
    .transform((v) => sanitizeStringList(v, 10, 120)),
  criteria: z
    .array(z.string().max(400))
    .max(30)
    .default([])
    .transform((v) => sanitizeStringList(v, 12, 160)),
  exclusions: z
    .array(z.string().max(400))
    .max(30)
    .default([])
    .transform((v) => sanitizeStringList(v, 12, 160)),
  sources: z
    .array(z.string().max(40))
    .max(10)
    .default([...RESEARCH_SOURCES])
    .transform((v) => sanitizeSources(v)),
  maxResultsPerSource: z
    .union([z.number(), z.string()])
    .optional()
    .transform((v) => clampMaxResults(v)),
});

export function defaultResearchBrief(profile: Profile): ResearchBrief {
  return {
    sector: "",
    keywords: [],
    location: cleanText(profile.zone, 150),
    targetRoles: [],
    criteria: [...DEFAULT_RESEARCH_CRITERIA],
    exclusions: [],
    sources: [...RESEARCH_SOURCES],
    maxResultsPerSource: RESEARCH_DEFAULT_MAX_RESULTS,
  };
}

export function computeResearchReadiness(brief: ResearchBrief): ResearchReadiness {
  const missing: string[] = [];
  if (!brief.sector.trim()) missing.push("Secteur ou type d'établissement cible");
  if (!brief.location.trim()) missing.push("Zone géographique");
  if (brief.sources.length === 0) missing.push("Au moins une source (Google Maps, Web, Facebook ou LinkedIn)");
  return { ready: missing.length === 0, missing };
}

/* ------------------------- Fusion d'un brief partiel ----------------------- */

/** Fusionne un brief partiel (réponse IA ou édition) dans un brief existant. */
export function mergeResearchBrief(
  current: ResearchBrief,
  patch: Record<string, unknown>,
  options: { keepSourcesIfEmpty?: boolean } = {},
): ResearchBrief {
  const next: ResearchBrief = {
    ...current,
    keywords: [...current.keywords],
    targetRoles: [...current.targetRoles],
    criteria: [...current.criteria],
    exclusions: [...current.exclusions],
    sources: [...current.sources],
  };

  if (typeof patch.sector === "string") next.sector = cleanText(patch.sector, 200);
  if (typeof patch.location === "string") next.location = cleanText(patch.location, 150);
  if (Array.isArray(patch.keywords)) next.keywords = sanitizeStringList(patch.keywords, 10, 120);
  if (Array.isArray(patch.targetRoles)) next.targetRoles = sanitizeStringList(patch.targetRoles, 10, 120);
  if (Array.isArray(patch.criteria)) next.criteria = sanitizeStringList(patch.criteria, 12, 160);
  if (Array.isArray(patch.exclusions)) next.exclusions = sanitizeStringList(patch.exclusions, 12, 160);
  if (Array.isArray(patch.sources)) {
    const sources = sanitizeSources(patch.sources);
    if (sources.length > 0 || !options.keepSourcesIfEmpty) next.sources = sources;
  }
  if (patch.maxResultsPerSource !== undefined) {
    next.maxResultsPerSource = clampMaxResults(patch.maxResultsPerSource, current.maxResultsPerSource);
  }
  return next;
}

/** Formate un brief en résumé lisible (Markdown court). */
export function describeBriefSummary(brief: ResearchBrief): string {
  const sources = brief.sources.map((source) => RESEARCH_SOURCE_LABELS[source]).join(", ") || "aucune";
  const details = [
    `**Secteur :** ${brief.sector}`,
    `**Zone :** ${brief.location}`,
    `**Sources :** ${sources}`,
    `**Résultats max par source :** ${brief.maxResultsPerSource}`,
  ];
  if (brief.targetRoles.length) details.push(`**Fonctions :** ${brief.targetRoles.join(", ")}`);
  if (brief.keywords.length) details.push(`**Mots-clés :** ${brief.keywords.join(", ")}`);
  return details.join(" · ");
}

/* --------------------------- Cadrage déterministe -------------------------- */

export type ResearchBriefMeta = {
  rolesAsked?: boolean;
};

export type DeterministicFramingResult = {
  brief: ResearchBrief;
  meta: ResearchBriefMeta;
  reply: string;
  ready: boolean;
};

const SKIP_ROLES_PATTERN =
  /^(non|aucun|aucune|pas de preference|peu importe|indifferent|indifferente|tout|tous|toutes|n importe|nimporte|sans|aucune fonction|pas de fonction|toutes fonctions|tous postes)[\s.!?]*$/i;

function parseRolesAnswer(message: string): string[] {
  const cleaned = message.replace(/\s+/g, " ").trim();
  if (!cleaned) return [];
  const normalized = cleaned
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
  if (SKIP_ROLES_PATTERN.test(normalized)) return [];
  if (/^(peu importe|aucune fonction|pas de fonction|pas de preference|sans preference)/.test(normalized)) {
    return [];
  }
  const parts = cleaned
    .split(/[,;\n/]+|\s+et\s+/i)
    .map((part) => part.replace(/^[-•*\s]+/, "").replace(/[.!]+$/, "").trim())
    .filter((part) => part.length >= 2 && part.length <= 120);
  return sanitizeStringList(parts, 10, 120);
}

function joinList(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} et ${items[items.length - 1]}`;
}

/** Question suivante du cadrage automatique (null si le brief est prêt). */
export function nextFramingQuestion(brief: ResearchBrief, meta: ResearchBriefMeta): string | null {
  if (!brief.sector.trim()) {
    return "Pour commencer, quel **secteur** ou type d'établissement ciblez-vous ? (ex. boulangeries, agences immobilières, restaurants…)";
  }
  if (!brief.location.trim()) {
    return "Sur quelle **zone géographique** voulez-vous chercher ? (ville, département ou région)";
  }
  if (!meta.rolesAsked) {
    return `Pour « ${brief.sector} » à ${brief.location}, quelles **fonctions** souhaitez-vous contacter ? (ex. gérant, responsable marketing — répondez « peu importe » pour ignorer)`;
  }
  if (brief.sources.length === 0) {
    return "Cochez au moins une source dans le brief à droite (Google Maps, Web, Facebook ou LinkedIn).";
  }
  return null;
}

function readySummary(brief: ResearchBrief): string {
  return [
    "Le brief est prêt.",
    describeBriefSummary(brief),
    "Vérifiez-le et modifiez-le si besoin à droite, puis cliquez sur « Lancer la recherche ».",
  ].join("\n\n");
}

export function initialResearchGreeting(profile: Profile, brief: ResearchBrief): string {
  const lines = [
    "Bonjour ! Je suis votre **agent de recherche de prospects**. Je vais vous aider à trouver des professionnels qualifiés via Apify (Google Maps, Web, Facebook, LinkedIn), puis à les qualifier avant import.",
  ];
  if (brief.location.trim()) {
    lines.push(
      `J'ai pré-rempli la **zone géographique** avec « ${brief.location} » d'après votre profil — vous pourrez la modifier dans le brief à droite.`,
    );
  }
  const question = nextFramingQuestion(brief, {}) ?? readySummary(brief);
  lines.push(question);
  return lines.join("\n\n");
}

/**
 * Fait avancer le cadrage sans IA : interprète le message utilisateur comme
 * réponse à la question en cours, met à jour le brief et renvoie la question
 * suivante (ou la confirmation que le brief est prêt).
 */
export function advanceResearchFramingDeterministic(
  brief: ResearchBrief,
  meta: ResearchBriefMeta,
  message: string,
): DeterministicFramingResult {
  const text = message.replace(/\s+/g, " ").trim().slice(0, 1000);
  let nextBrief: ResearchBrief = {
    ...brief,
    keywords: [...brief.keywords],
    targetRoles: [...brief.targetRoles],
    criteria: [...brief.criteria],
    exclusions: [...brief.exclusions],
    sources: [...brief.sources],
  };
  let nextMeta: ResearchBriefMeta = { ...meta };
  const acknowledgements: string[] = [];

  if (!nextBrief.sector.trim()) {
    const sector = cleanText(text, 200);
    if (sector.length >= 2) {
      nextBrief.sector = sector;
      acknowledgements.push(`Bien noté : **${sector}**.`);
    }
  } else if (!nextBrief.location.trim()) {
    const location = cleanText(text, 150);
    if (location.length >= 2 && location.length <= 150) {
      nextBrief.location = location;
      acknowledgements.push(`Zone géographique : **${location}**.`);
    }
  } else if (!nextMeta.rolesAsked) {
    nextMeta = { ...nextMeta, rolesAsked: true };
    const roles = parseRolesAnswer(text);
    nextBrief.targetRoles = roles;
    if (roles.length) acknowledgements.push(`Fonctions ciblées : ${joinList(roles)}.`);
    else acknowledgements.push("Sans fonction particulière : tous les contacts pertinents seront considérés.");
  } else if (text) {
    // Message libre après le cadrage : on ne l'invente pas dans le brief.
    acknowledgements.push(
      `J'ai bien noté : « ${text.length > 160 ? text.slice(0, 159).trimEnd() + "…" : text} ». Si vous voulez l'ajouter au brief, modifiez les mots-clés, critères ou exclusions à droite.`,
    );
  }

  const readiness = computeResearchReadiness(nextBrief);
  const question = nextFramingQuestion(nextBrief, nextMeta);
  const parts: string[] = [];
  if (acknowledgements.length) parts.push(acknowledgements.join(" "));
  if (!readiness.ready) {
    parts.push(question ?? `Il manque encore : ${readiness.missing.join(", ")}.`);
    return { brief: nextBrief, meta: nextMeta, reply: parts.join("\n\n"), ready: false };
  }
  if (!nextMeta.rolesAsked) {
    // Le brief est techniquement prêt, mais on pose encore la question
    // optionnelle sur les fonctions avant de conclure.
    parts.push(
      question ??
        "Quelles **fonctions** souhaitez-vous contacter ? (répondez « peu importe » pour ignorer)",
    );
    return { brief: nextBrief, meta: nextMeta, reply: parts.join("\n\n"), ready: true };
  }
  parts.push(readySummary(nextBrief));
  return { brief: nextBrief, meta: nextMeta, reply: parts.join("\n\n"), ready: true };
}
