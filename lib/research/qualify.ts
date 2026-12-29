import { AiError, createJsonCompletion, parseJsonLoose, type ProviderMessage } from "../ai";
import type {
  ResearchBrief,
  ResearchCandidate,
  ResearchCandidateLevel,
  ResearchScoreBreakdown,
} from "../types";
import type { RuleScore } from "./normalize";

/**
 * Qualification hybride : un score pondéré par règles (contact, secteur, zone,
 * web, signaux, qualité du site) est déjà calculé et enrichi. L'IA ne remplace
 * pas ce score : elle l'ajuste au maximum de ±10 points selon le brief et les
 * faits fournis, puis rédige une justification courte.
 * En cas d'échec, les scores par règles locales sont conservés.
 */

const BATCH_SIZE = 10;
const MAX_CANDIDATES_QUALIFIED_BY_AI = 40;
const MAX_AI_ADJUSTMENT = 10;

const QUALIFICATION_SYSTEM_PROMPT = `Tu es un expert en qualification de prospects B2B. On te fournit un brief de recherche et une liste de candidats issus de données publiques (Apify) et enrichis par la lecture de leur site web.

RÈGLE ABSOLUE — ZÉRO INVENTION:
- Tu ne disposes que des champs fournis. N'invente jamais d'email, de téléphone, d'adresse, de taille d'entreprise, de chiffre d'affaires ni aucune information absente.
- Un score pondéré par règles t'est fourni pour chaque candidat (contact, secteur, zone, présence web, signaux d'activité, qualité du site), avec ses points forts, ses points à vérifier et ses critères éliminatoires.
- Ton rôle est d'ajuster ce score de base de -10 à +10 points maximum : bonus si l'activité, le site ou les signaux confirment clairement le brief ; malus si le secteur est hors cible, le site est inactif ou les informations sont incohérentes.
- Ne remets jamais en cause un critère éliminatoire : si le candidat est déjà écarté, l'ajustement doit être 0.
- "reason" est une justification courte en français (2 phrases maximum), citant uniquement les faits fournis.
- N'attribue que les identifiants (id) présents dans la liste fournie.

Réponds UNIQUEMENT par un objet JSON valide, sans texte autour ni balises de code :
{"results":[{"id":123,"adjustment":0,"reason":"..."}]}`;

export type AiScore = RuleScore & { by: "ia"; breakdown: ResearchScoreBreakdown };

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
  const byId = new Map(selected.map((candidate) => [candidate.id, candidate]));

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
      description: candidate.description ? candidate.description.slice(0, 500) : undefined,
      source: candidate.source,
      score_regles: candidate.score,
      points_forts: candidate.scoreBreakdown?.strengths ?? [],
      points_a_verifier: candidate.scoreBreakdown?.weaknesses ?? [],
      criteres_eliminatoires: candidate.scoreBreakdown?.disqualifiers ?? [],
      enrichissement: candidate.enrichment
        ? {
            email: candidate.enrichment.emailStatus,
            telephone: candidate.enrichment.phoneStatus,
            site: candidate.enrichment.siteStatus,
            titre_site: candidate.enrichment.siteTitle || undefined,
            description_site: candidate.enrichment.siteDescription
              ? candidate.enrichment.siteDescription.slice(0, 300)
              : undefined,
          }
        : undefined,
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
        const candidate = byId.get(id);
        if (!candidate) continue;

        let adjustment = 0;
        const rawAdjustment =
          typeof record.adjustment === "number"
            ? record.adjustment
            : typeof record.adjustment === "string"
              ? Number(record.adjustment)
              : Number.NaN;
        if (Number.isFinite(rawAdjustment)) {
          adjustment = Math.min(
            MAX_AI_ADJUSTMENT,
            Math.max(-MAX_AI_ADJUSTMENT, Math.round(rawAdjustment)),
          );
        } else {
          // Compatibilité avec un ancien format qui renvoyait directement un score.
          const legacyScore = clampScore(record.score);
          if (legacyScore === null) continue;
          adjustment = Math.min(
            MAX_AI_ADJUSTMENT,
            Math.max(-MAX_AI_ADJUSTMENT, legacyScore - candidate.score),
          );
        }

        const disqualified = (candidate.scoreBreakdown?.disqualifiers.length ?? 0) > 0;
        if (disqualified) adjustment = 0;
        const finalScore = disqualified
          ? 0
          : Math.min(100, Math.max(0, candidate.score + adjustment));
        const reason =
          typeof record.reason === "string" && record.reason.trim()
            ? record.reason.replace(/\s+/g, " ").trim().slice(0, 300)
            : disqualified
              ? candidate.scoreReason
              : "Score ajusté par l'IA à partir des règles pondérées.";
        const breakdown: ResearchScoreBreakdown = candidate.scoreBreakdown
          ? { ...candidate.scoreBreakdown, total: finalScore, aiAdjustment: adjustment }
          : {
              total: finalScore,
              criteria: [],
              disqualifiers: [],
              strengths: [],
              weaknesses: [],
              aiAdjustment: adjustment,
            };
        scores.set(id, {
          score: finalScore,
          level: disqualified ? "low" : toLevel(undefined, finalScore),
          reason: disqualified ? candidate.scoreReason : reason,
          breakdown,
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
