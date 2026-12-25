import { AiError, createJsonCompletion, parseJsonLoose, type ProviderMessage } from "../ai";
import type { ResearchBrief, ResearchCandidate, ResearchCandidateLevel } from "../types";
import type { RuleScore } from "./normalize";

/**
 * Qualification des candidats par l'IA : score 0-100, niveau et justification
 * calculés uniquement à partir des champs réellement extraits par Apify.
 * En cas d'échec, les scores par règles locales sont conservés.
 */

const BATCH_SIZE = 10;
const MAX_CANDIDATES_QUALIFIED_BY_AI = 40;

const QUALIFICATION_SYSTEM_PROMPT = `Tu es un expert en qualification de prospects B2B. On te fournit un brief de recherche et une liste de candidats issus de données publiques (Apify).

RÈGLE ABSOLUE — ZÉRO INVENTION:
- Tu ne disposes que des champs fournis. N'invente jamais d'email, de téléphone, d'adresse, de taille d'entreprise, de chiffre d'affaires ni aucune information absente.
- Évalue chaque candidat de 0 à 100 selon le brief et ses critères : présence de coordonnées directes (email/téléphone), site web ou page active, correspondance avec le secteur et la zone recherchés, note/avis/abonnés comme signaux d'activité, respect des exclusions.
- Un candidat sans aucun moyen de contact ni présence en ligne vérifiable doit obtenir un score faible.
- "reason" est une justification courte en français (2 phrases maximum), citant uniquement les faits fournis.
- N'attribue que les identifiants (id) présents dans la liste fournie.

Niveaux : "qualified" si score >= 65, "review" si score entre 35 et 64, "low" si score < 35.

Réponds UNIQUEMENT par un objet JSON valide, sans texte autour ni balises de code :
{"results":[{"id":123,"score":0,"level":"qualified|review|low","reason":"..."}]}`;

export type AiScore = RuleScore & { by: "ia" };

export type QualificationBatchResult = {
  scores: Map<number, AiScore>;
  error: string | null;
};

function clampScore(raw: unknown): number | null {
  const n = typeof raw === "number" ? raw : typeof raw === "string" ? Number(raw) : Number.NaN;
  if (!Number.isFinite(n)) return null;
  return Math.min(100, Math.max(0, Math.round(n)));
}

function toLevel(raw: unknown, score: number): ResearchCandidateLevel {
  if (raw === "qualified" || raw === "review" || raw === "low") return raw;
  return score >= 65 ? "qualified" : score >= 35 ? "review" : "low";
}

export async function qualifyCandidatesWithAi(
  candidates: ResearchCandidate[],
  brief: ResearchBrief,
): Promise<QualificationBatchResult> {
  const scores = new Map<number, AiScore>();
  if (candidates.length === 0) return { scores, error: null };

  const selected = [...candidates]
    .sort((a, b) => b.score - a.score || a.id - b.id)
    .slice(0, MAX_CANDIDATES_QUALIFIED_BY_AI);

  let error: string | null = null;

  for (let index = 0; index < selected.length; index += BATCH_SIZE) {
    const batch = selected.slice(index, index + BATCH_SIZE);
    const payload = batch.map((candidate) => ({
      id: candidate.id,
      nom: candidate.name,
      secteur: candidate.sector || undefined,
      ville: candidate.city || undefined,
      adresse: candidate.address || undefined,
      telephone: candidate.phone || undefined,
      email: candidate.email || undefined,
      site: candidate.website || undefined,
      facebook: candidate.facebook || undefined,
      linkedin: candidate.linkedin || undefined,
      note: candidate.rating ?? undefined,
      avis: candidate.reviewsCount ?? undefined,
      abonnes: candidate.followers ?? undefined,
      description: candidate.description ? candidate.description.slice(0, 400) : undefined,
      source: candidate.source,
    }));

    const messages: ProviderMessage[] = [
      { role: "system", content: QUALIFICATION_SYSTEM_PROMPT },
      {
        role: "user",
        content: JSON.stringify(
          {
            brief: {
              secteur: brief.sector,
              zone: brief.location,
              fonctions: brief.targetRoles,
              criteres: brief.criteria,
              exclusions: brief.exclusions,
              motsCles: brief.keywords,
            },
            candidats: payload,
          },
          null,
          2,
        ),
      },
    ];

    try {
      const raw = await createJsonCompletion(messages, { temperature: 0.1, timeoutMs: 120_000 });
      let parsed: unknown;
      try {
        parsed = parseJsonLoose(raw);
      } catch {
        throw new AiError("La réponse de l'IA pour la qualification est inexploitable (JSON invalide).");
      }
      const results = (parsed as { results?: unknown })?.results;
      if (!Array.isArray(results)) {
        throw new AiError("La réponse de l'IA pour la qualification est incomplète.");
      }
      const known = new Set(batch.map((candidate) => candidate.id));
      for (const entry of results) {
        if (!entry || typeof entry !== "object") continue;
        const record = entry as Record<string, unknown>;
        const id = Number(record.id);
        if (!Number.isInteger(id) || !known.has(id)) continue;
        const score = clampScore(record.score);
        if (score === null) continue;
        const reason =
          typeof record.reason === "string" && record.reason.trim()
            ? record.reason.replace(/\s+/g, " ").trim().slice(0, 300)
            : "Score attribué par l'IA.";
        scores.set(id, {
          score,
          level: toLevel(record.level, score),
          reason,
          by: "ia",
        });
      }
    } catch (err) {
      error =
        err instanceof AiError
          ? err.message
          : "La qualification par IA a échoué de manière inattendue.";
      break;
    }
  }

  return { scores, error };
}
