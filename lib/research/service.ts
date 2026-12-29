import { getAiBackend, AiError } from "../ai";
import { BillingError } from "../billing";
import { assertProspectCapacity, consumeCounters, refundCounters } from "../billing-service";
import { getProfile, listProspects, createProspect } from "../repo";
import {
  RESEARCH_SOURCE_LABELS,
  type ResearchBrief,
  type ResearchCandidate,
  type ResearchImportResponse,
  type ResearchMessageResponse,
  type ResearchMode,
  type ResearchRunDetail,
  type ResearchRunSummary,
  type ResearchStatusResponse,
} from "../types";
import { buildActorInput, getActorIds } from "./actors";
import {
  ApifyError,
  abortApifyActorRun,
  getApifyActorRun,
  getApifyDatasetItems,
  isApifyConfigured,
  startApifyActorRun,
  testApifyConnection,
} from "./apify";
import {
  RESEARCH_DEFAULT_MAX_RESULTS,
  RESEARCH_MAX_RESULTS_CAP,
  advanceResearchFramingDeterministic,
  computeResearchReadiness,
  defaultResearchBrief,
  initialResearchGreeting,
  mergeResearchBrief,
  type ResearchBriefMeta,
} from "./brief";
import { enrichCandidatesBatch } from "./enrich";
import { askFramingAgent } from "./framing";
import {
  candidateDedupeKeys,
  normalizeSourceItems,
  normalizeToken,
  prospectMatchKeys,
  scoreCandidateByRules,
  type CandidateFields,
} from "./normalize";
import { qualifyCandidatesWithAi } from "./qualify";
import {
  addResearchMessageRow,
  claimResearchQualification,
  clearResearchRunResults,
  createResearchRunRow,
  deleteResearchRunRow,
  finishResearchQualificationRow,
  getResearchRunRecord,
  insertResearchCandidate,
  listResearchCandidateFieldsRecords,
  listResearchCandidates,
  listResearchMessages,
  listResearchRunSummaries,
  listResearchSources,
  replaceResearchSources,
  setResearchCandidateExisting,
  setResearchCandidateImported,
  updateResearchCandidateAfterEnrichment,
  updateResearchCandidateContent,
  updateResearchCandidateScore,
  updateResearchRunBriefRow,
  updateResearchRunFields,
  updateResearchRunMetaRow,
  updateResearchSourceRow,
  type ResearchCandidateFieldsRecord,
  type ResearchRunRecord,
} from "./repo";

/**
 * Logique métier de l'agent de recherche : cadrage, lancement Apify,
 * progression (récupération des datasets, normalisation, déduplication,
 * qualification) et import des candidats vers les prospects.
 */

export class ResearchError extends Error {
  constructor(
    message: string,
    readonly status: number = 400,
  ) {
    super(message);
    this.name = "ResearchError";
  }
}

const QUALIFICATION_STALE_MS = 180_000;
const MAX_MESSAGE_LENGTH = 2000;

function buildRunTitle(brief: ResearchBrief): string {
  const parts = [brief.sector.trim(), brief.location.trim()].filter(Boolean);
  if (parts.length === 0) return "Nouvelle recherche";
  return parts.join(" · ").slice(0, 120);
}

function sourceTimeoutMs(): number {
  const raw = Number(process.env.APIFY_SOURCE_TIMEOUT_SECONDS ?? "");
  const seconds = Number.isFinite(raw) && raw > 0 ? raw : 300;
  return Math.min(1200, Math.max(30, Math.round(seconds))) * 1000;
}

async function requireRun(userId: string, id: number): Promise<ResearchRunRecord> {
  const run = await getResearchRunRecord(userId, id);
  if (!run) throw new ResearchError("Recherche introuvable.", 404);
  return run;
}

/* --------------------------------- Statut ---------------------------------- */

export async function getResearchStatus(probe = false): Promise<ResearchStatusResponse> {
  const result: ResearchStatusResponse = {
    configured: isApifyConfigured(),
    actors: getActorIds(),
    defaultMaxResults: RESEARCH_DEFAULT_MAX_RESULTS,
    maxResultsCap: RESEARCH_MAX_RESULTS_CAP,
  };
  if (probe) {
    if (!result.configured) {
      result.probe = {
        ok: false,
        message:
          "Apify n'est pas configuré : ajoutez APIFY_TOKEN côté serveur puis redémarrez l'application.",
      };
    } else {
      result.probe = await testApifyConnection();
    }
  }
  return result;
}

/* ----------------------------------- Runs ---------------------------------- */

export async function getResearchRunDetail(
  userId: string,
  id: number,
): Promise<ResearchRunDetail> {
  const record = await requireRun(userId, id);
  const [messages, sources, candidates] = await Promise.all([
    listResearchMessages(userId, record.id),
    listResearchSources(userId, record.id),
    listResearchCandidates(userId, record.id),
  ]);
  return {
    id: record.id,
    title: record.title,
    status: record.status,
    brief: record.brief,
    readiness: computeResearchReadiness(record.brief),
    mode: record.mode,
    qualification: record.qualification,
    qualificationBy: record.qualificationBy,
    qualificationNotice: record.qualificationNotice,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
    messages,
    sources,
    candidates,
  };
}

export async function listResearchRuns(userId: string): Promise<ResearchRunSummary[]> {
  return listResearchRunSummaries(userId);
}

export async function createResearchRun(userId: string): Promise<ResearchRunDetail> {
  const profile = await getProfile(userId);
  const brief = defaultResearchBrief(profile);
  const id = await createResearchRunRow(userId, brief, "Nouvelle recherche");
  await addResearchMessageRow(userId, id, "assistant", initialResearchGreeting(profile, brief));
  return getResearchRunDetail(userId, id);
}

export async function deleteResearchRun(userId: string, id: number): Promise<void> {
  const record = await requireRun(userId, id);
  if (record.status === "running") {
    const sources = await listResearchSources(userId, id);
    await Promise.all(
      sources
        .filter((source) => source.apifyRunId && source.status === "running")
        .map((source) => abortApifyActorRun(source.apifyRunId as string)),
    );
  }
  await deleteResearchRunRow(userId, id);
}

export async function saveResearchBrief(
  userId: string,
  id: number,
  patch: Record<string, unknown>,
): Promise<ResearchRunDetail> {
  const record = await requireRun(userId, id);
  if (record.status === "running") {
    throw new ResearchError(
      "La recherche est en cours : le brief ne peut plus être modifié. Attendez la fin de la recherche.",
      409,
    );
  }
  if (record.status === "completed" || record.status === "failed") {
    throw new ResearchError(
      "Cette recherche est terminée : créez une nouvelle recherche pour définir un autre brief.",
      409,
    );
  }
  const brief = mergeResearchBrief(record.brief, patch);
  await updateResearchRunBriefRow(userId, id, brief);
  const readiness = computeResearchReadiness(brief);
  await updateResearchRunFields(userId, id, {
    title: buildRunTitle(brief),
    status: readiness.ready ? "ready" : "framing",
  });
  return getResearchRunDetail(userId, id);
}

export async function sendResearchMessage(
  userId: string,
  id: number,
  rawMessage: string,
): Promise<ResearchMessageResponse> {
  const record = await requireRun(userId, id);
  if (record.status === "running") {
    throw new ResearchError(
      "La recherche est en cours : attendez la fin avant d'envoyer un nouveau message.",
      409,
    );
  }
  if (record.status === "completed" || record.status === "failed") {
    throw new ResearchError(
      "Cette recherche est terminée : créez une nouvelle recherche pour ajuster le brief.",
      409,
    );
  }
  const content = rawMessage.replace(/\r\n/g, "\n").trim().slice(0, MAX_MESSAGE_LENGTH);
  if (content.length < 1) {
    throw new ResearchError("Écrivez un message avant de l'envoyer.");
  }

  await addResearchMessageRow(userId, id, "user", content);
  const messages = await listResearchMessages(userId, id);
  const profile = await getProfile(userId);

  let mode: ResearchMode = "local";
  let notice: string | null = null;
  let nextBrief: ResearchBrief;
  let nextMeta: ResearchBriefMeta;
  let reply: string;

  if (getAiBackend() !== "demo") {
    try {
      const result = await askFramingAgent({
        messages,
        brief: record.brief,
        meta: record.meta,
        profile,
      });
      nextBrief = result.brief;
      nextMeta = {
        ...record.meta,
        ...(result.brief.targetRoles.length > 0 || result.ready ? { rolesAsked: true } : {}),
      };
      reply = result.reply;
      mode = "ia";
    } catch (error) {
      const detail =
        error instanceof AiError
          ? error.message
          : "erreur inattendue du fournisseur d'IA.";
      notice = `L'IA n'a pas répondu : ${detail} Le cadrage automatique a pris le relais pour cette question.`;
      const fallback = advanceResearchFramingDeterministic(record.brief, record.meta, content);
      nextBrief = fallback.brief;
      nextMeta = fallback.meta;
      reply = fallback.reply;
    }
  } else {
    const fallback = advanceResearchFramingDeterministic(record.brief, record.meta, content);
    nextBrief = fallback.brief;
    nextMeta = fallback.meta;
    reply = fallback.reply;
  }

  await updateResearchRunBriefRow(userId, id, nextBrief);
  await updateResearchRunMetaRow(userId, id, nextMeta);
  const readiness = computeResearchReadiness(nextBrief);
  await updateResearchRunFields(userId, id, {
    title: buildRunTitle(nextBrief),
    status: readiness.ready ? "ready" : "framing",
    mode,
  });
  await addResearchMessageRow(userId, id, "assistant", reply);
  return { run: await getResearchRunDetail(userId, id), mode, notice };
}

/* ---------------------------------- Lancement ------------------------------ */

export async function startResearchRun(userId: string, id: number): Promise<ResearchRunDetail> {
  const record = await requireRun(userId, id);
  if (record.status === "running") {
    throw new ResearchError(
      "Une recherche est déjà en cours pour ce brief. Attendez la fin avant de la relancer.",
      409,
    );
  }
  const readiness = computeResearchReadiness(record.brief);
  if (!readiness.ready) {
    throw new ResearchError(
      `Le brief est incomplet : ${readiness.missing.join(", ")}. Complétez-le avant de lancer la recherche.`,
      400,
    );
  }
  if (!isApifyConfigured()) {
    throw new ResearchError(
      "Apify n'est pas configuré : ajoutez APIFY_TOKEN côté serveur puis redémarrez l'application.",
      400,
    );
  }

  const plans = record.brief.sources.map((source) => ({
    source,
    ...buildActorInput(source, record.brief),
  }));

  const consumed = await consumeCounters(userId, { apifyRuns: 1 });
  await clearResearchRunResults(userId, id);
  await replaceResearchSources(
    userId,
    id,
    plans.map((plan) => ({ source: plan.source, actorId: plan.actorId, input: plan.input })),
  );
  const rows = await listResearchSources(userId, id);
  const rowBySource = new Map(rows.map((row) => [row.source, row]));

  await updateResearchRunFields(userId, id, {
    status: "running",
    qualification: "none",
    qualificationBy: "",
    qualificationNotice: null,
  });

  const startedAt = new Date().toISOString();
  const results = await Promise.all(
    plans.map(async (plan) => {
      const row = rowBySource.get(plan.source);
      if (!row) return { source: plan.source, ok: false };
      try {
        await updateResearchSourceRow(userId, row.id, { status: "running", startedAt, error: null });
        const started = await startApifyActorRun(plan.actorId, plan.input);
        await updateResearchSourceRow(userId, row.id, {
          apifyRunId: started.runId,
          datasetId: started.datasetId,
          status: "running",
        });
        return { source: plan.source, ok: true };
      } catch (error) {
        const message =
          error instanceof ApifyError
            ? error.message
            : "Impossible de démarrer le run Apify pour cette source.";
        await updateResearchSourceRow(userId, row.id, {
          status: "failed",
          error: message,
          finishedAt: new Date().toISOString(),
        });
        return { source: plan.source, ok: false };
      }
    }),
  );

  const startedCount = results.filter((result) => result.ok).length;
  const failedCount = results.length - startedCount;

  if (startedCount === 0) {
    await refundCounters(userId, consumed.periodStart, { apifyRuns: 1 });
    await updateResearchRunFields(userId, id, { status: "failed" });
    await addResearchMessageRow(
      userId,
      id,
      "assistant",
      "La recherche n'a pas pu démarrer sur les sources sélectionnées. Consultez le détail des erreurs ci-dessous, vérifiez votre jeton Apify et les identifiants d'acteurs, puis réessayez.",
    );
  } else {
    const parts = [
      `Recherche lancée sur ${startedCount} source${startedCount > 1 ? "s" : ""}`,
    ];
    if (failedCount > 0) {
      parts.push(
        `(${failedCount} source${failedCount > 1 ? "s" : ""} n'a pas pu démarrer)`,
      );
    }
    parts.push(
      "Les résultats s'affichent au fur et à mesure — comptez quelques minutes selon les sources.",
    );
    await addResearchMessageRow(userId, id, "assistant", parts.join(" ") + ".");
  }

  return getResearchRunDetail(userId, id);
}

/* --------------------------------- Progression ----------------------------- */

export async function getResearchProgress(userId: string, id: number): Promise<ResearchRunDetail> {
  const record = await requireRun(userId, id);
  if (record.status !== "running") {
    if (record.status === "completed" && record.qualification === "pending") {
      const updatedAt = Date.parse(record.updatedAt);
      if (!Number.isFinite(updatedAt) || Date.now() - updatedAt > QUALIFICATION_STALE_MS) {
        if (await claimResearchQualification(userId, id, QUALIFICATION_STALE_MS)) {
          void runQualificationInBackground(userId, id);
        }
      }
    }
    return getResearchRunDetail(userId, id);
  }

  await pollResearchSources(userId, record);
  return getResearchRunDetail(userId, id);
}

function isTerminalApifyError(error: unknown): boolean {
  return (
    error instanceof ApifyError &&
    typeof error.status === "number" &&
    [400, 401, 402, 403, 404].includes(error.status)
  );
}

async function pollResearchSources(userId: string, record: ResearchRunRecord): Promise<void> {
  const timeoutMs = sourceTimeoutMs();
  const timeoutSeconds = Math.round(timeoutMs / 1000);
  let sources = await listResearchSources(userId, record.id);

  for (const source of sources) {
    if (source.status !== "pending" && source.status !== "running") continue;

    if (!source.apifyRunId) {
      await updateResearchSourceRow(userId, source.id, {
        status: "failed",
        error: "La source n'a pas pu être démarrée.",
        finishedAt: new Date().toISOString(),
      });
      continue;
    }

    const startedAt = source.startedAt ? Date.parse(source.startedAt) : Date.now();
    if (Number.isFinite(startedAt) && Date.now() - startedAt > timeoutMs) {
      await abortApifyActorRun(source.apifyRunId);
      await updateResearchSourceRow(userId, source.id, {
        status: "failed",
        error: `Délai dépassé (${timeoutSeconds} s) : la source a été arrêtée automatiquement.`,
        finishedAt: new Date().toISOString(),
      });
      continue;
    }

    let info;
    try {
      info = await getApifyActorRun(source.apifyRunId);
    } catch (error) {
      const message =
        error instanceof ApifyError
          ? error.message
          : "Impossible de vérifier l'état du run Apify.";
      if (isTerminalApifyError(error)) {
        await updateResearchSourceRow(userId, source.id, {
          status: "failed",
          error: message,
          finishedAt: new Date().toISOString(),
        });
      } else {
        await updateResearchSourceRow(userId, source.id, { status: "running", error: message });
      }
      continue;
    }

    const datasetId = info.datasetId ?? source.datasetId;

    if (info.status === "SUCCEEDED") {
      if (!datasetId) {
        await updateResearchSourceRow(userId, source.id, {
          status: "failed",
          datasetId: null,
          error: "Apify n'a pas renvoyé de jeu de données pour cette source.",
          finishedAt: new Date().toISOString(),
        });
        continue;
      }
      let items: unknown[];
      try {
        items = await getApifyDatasetItems(
          datasetId,
          Math.min(500, Math.max(10, record.brief.maxResultsPerSource * 3)),
        );
      } catch (error) {
        const message =
          error instanceof ApifyError
            ? error.message
            : "Impossible de récupérer les résultats Apify de cette source.";
        if (isTerminalApifyError(error)) {
          await updateResearchSourceRow(userId, source.id, {
            status: "failed",
            datasetId,
            error: message,
            finishedAt: new Date().toISOString(),
          });
        } else {
          await updateResearchSourceRow(userId, source.id, { status: "running", datasetId, error: message });
        }
        continue;
      }
      try {
        await ingestSourceItems(userId, record, source.source, items);
      } catch {
        await updateResearchSourceRow(userId, source.id, {
          status: "failed",
          datasetId,
          error: "Les résultats Apify n'ont pas pu être enregistrés.",
          finishedAt: new Date().toISOString(),
        });
        continue;
      }
      await updateResearchSourceRow(userId, source.id, {
        status: "succeeded",
        datasetId,
        error: null,
        itemCount: items.length,
        finishedAt: new Date().toISOString(),
      });
      continue;
    }

    if (
      info.status === "FAILED" ||
      info.status === "ABORTED" ||
      info.status === "ABORTING" ||
      info.status === "TIMED_OUT"
    ) {
      const label =
        info.status === "FAILED"
          ? "Le run Apify a échoué."
          : info.status === "TIMED_OUT"
            ? "Le run Apify a dépassé le délai maximal côté Apify."
            : "Le run Apify a été interrompu.";
      const detail = info.statusMessage
        ? ` Détail : ${info.statusMessage.replace(/\s+/g, " ").trim().slice(0, 200)}`
        : "";
      await updateResearchSourceRow(userId, source.id, {
        status: "failed",
        datasetId,
        error: `${label}${detail}`,
        finishedAt: new Date().toISOString(),
      });
      continue;
    }

    // READY / RUNNING / autres statuts non terminaux : on continue d'attendre.
    await updateResearchSourceRow(userId, source.id, { status: "running", datasetId, error: null });
  }

  sources = await listResearchSources(userId, record.id);
  const terminal = sources.every(
    (source) => source.status === "succeeded" || source.status === "failed",
  );
  if (!terminal) return;

  const succeededCount = sources.filter((source) => source.status === "succeeded").length;
  const candidates = await listResearchCandidates(userId, record.id);
  const finalStatus = succeededCount > 0 ? "completed" : "failed";
  await updateResearchRunFields(userId, record.id, { status: finalStatus });
  await addCompletionMessage(userId, record.id, finalStatus, succeededCount, sources.length, candidates.length);

  if (candidates.length === 0) {
    await finishResearchQualificationRow(userId, record.id, "rules", null);
    return;
  }

  if (await claimResearchQualification(userId, record.id, QUALIFICATION_STALE_MS)) {
    void runQualificationInBackground(userId, record.id);
  }
}

async function addCompletionMessage(
  userId: string,
  runId: number,
  finalStatus: "completed" | "failed",
  succeededCount: number,
  totalSources: number,
  candidateCount: number,
): Promise<void> {
  if (finalStatus === "failed") {
    await addResearchMessageRow(
      userId,
      runId,
      "assistant",
      "La recherche a échoué sur toutes les sources. Consultez le détail des erreurs ci-dessous, vérifiez votre jeton Apify et les acteurs configurés, puis relancez la recherche.",
    );
    return;
  }
  if (candidateCount === 0) {
    await addResearchMessageRow(
      userId,
      runId,
      "assistant",
      "Recherche terminée, mais aucune source n'a renvoyé de candidat exploitable. Vérifiez le brief ou essayez d'autres mots-clés.",
    );
    return;
  }
  const plural = candidateCount > 1 ? "s" : "";
  await addResearchMessageRow(
    userId,
    runId,
    "assistant",
    `Recherche terminée : ${candidateCount} candidat${plural} récupéré${plural} et dédoublonné${plural} (${succeededCount} source${succeededCount > 1 ? "s" : ""} sur ${totalSources}). Consultez les résultats ci-dessous pour filtrer, sélectionner et importer.`,
  );
}

/* --------------------------- Normalisation / dédup ------------------------- */

function mergeFields(current: CandidateFields, incoming: CandidateFields): CandidateFields {
  return {
    name: current.name || incoming.name,
    sector: current.sector || incoming.sector,
    city: current.city || incoming.city,
    address: current.address || incoming.address,
    phone: current.phone || incoming.phone,
    email: current.email || incoming.email,
    website: current.website || incoming.website,
    facebook: current.facebook || incoming.facebook,
    linkedin: current.linkedin || incoming.linkedin,
    instagram: current.instagram || incoming.instagram,
    rating: current.rating ?? incoming.rating,
    reviewsCount:
      current.reviewsCount === null
        ? incoming.reviewsCount
        : incoming.reviewsCount === null
          ? current.reviewsCount
          : Math.max(current.reviewsCount, incoming.reviewsCount),
    followers:
      current.followers === null
        ? incoming.followers
        : incoming.followers === null
          ? current.followers
          : Math.max(current.followers, incoming.followers),
    description:
      incoming.description.length > current.description.length
        ? incoming.description
        : current.description,
    sourceUrl: current.sourceUrl || incoming.sourceUrl,
  };
}

async function buildProspectIndex(userId: string, countryCode: string): Promise<Map<string, number>> {
  const map = new Map<string, number>();
  for (const prospect of await listProspects(userId)) {
    for (const key of prospectMatchKeys(prospect, countryCode)) {
      if (!map.has(key)) map.set(key, prospect.id);
    }
  }
  return map;
}

function matchProspectId(
  fields: CandidateFields,
  index: Map<string, number>,
  countryCode: string,
): number | null {
  for (const key of candidateDedupeKeys(fields, countryCode)) {
    const id = index.get(key);
    if (id) return id;
  }
  return null;
}

async function ingestSourceItems(
  userId: string,
  record: ResearchRunRecord,
  source: ResearchCandidate["source"],
  items: unknown[],
): Promise<void> {
  const fieldsList = normalizeSourceItems(source, items);
  if (fieldsList.length === 0) return;

  const countryCode = (await getProfile(userId)).countryCode || "33";
  const brief = record.brief;
  const maxResults = Math.min(
    RESEARCH_MAX_RESULTS_CAP,
    Math.max(1, brief.maxResultsPerSource),
  );

  const existing = await listResearchCandidateFieldsRecords(userId, record.id);
  const byKey = new Map<string, ResearchCandidateFieldsRecord>();
  const addKeys = (candidate: ResearchCandidateFieldsRecord) => {
    for (const key of candidateDedupeKeys(candidate.fields, countryCode)) {
      if (!byKey.has(key)) byKey.set(key, candidate);
    }
  };
  existing.forEach(addKeys);

  let sourceCount = existing.filter((candidate) => candidate.source === source).length;
  const prospectIndex = await buildProspectIndex(userId, countryCode);

  for (const incoming of fieldsList) {
    const incomingKeys = candidateDedupeKeys(incoming, countryCode);
    let duplicate: ResearchCandidateFieldsRecord | null = null;
    for (const key of incomingKeys) {
      const hit = byKey.get(key);
      if (hit) {
        duplicate = hit;
        break;
      }
    }

    if (duplicate) {
      const merged = mergeFields(duplicate.fields, incoming);
      const score = scoreCandidateByRules(merged, brief, { countryCode });
      const existingProspectId =
        matchProspectId(merged, prospectIndex, countryCode) ?? duplicate.existingProspectId;
      const primaryKey = candidateDedupeKeys(merged, countryCode)[0] ?? duplicate.dedupeKey;
      await updateResearchCandidateContent(
        userId,
        duplicate.id,
        primaryKey,
        merged,
        score,
        existingProspectId,
      );
      duplicate.fields = merged;
      duplicate.dedupeKey = primaryKey;
      duplicate.existingProspectId = existingProspectId;
      addKeys(duplicate);
      continue;
    }

    if (sourceCount >= maxResults) continue;

    const score = scoreCandidateByRules(incoming, brief, { countryCode });
    const existingProspectId = matchProspectId(incoming, prospectIndex, countryCode);
    const primaryKey =
      incomingKeys[0] ?? `name:${normalizeToken(incoming.name)}:${source}:${Date.now()}`;
    const created = await insertResearchCandidate(
      userId,
      record.id,
      source,
      primaryKey,
      incoming,
      score,
      existingProspectId,
    );
    const entry: ResearchCandidateFieldsRecord = {
      id: created.id,
      source,
      dedupeKey: primaryKey,
      fields: { ...incoming },
      existingProspectId,
      importedProspectId: null,
    };
    existing.push(entry);
    addKeys(entry);
    sourceCount += 1;
  }
}

/* ------------------------------ Enrichissement ----------------------------- */

function enrichmentLimit(): number {
  const raw = Number(process.env.RESEARCH_ENRICH_LIMIT ?? "");
  const value = Number.isFinite(raw) && raw > 0 ? Math.round(raw) : 25;
  return Math.min(60, Math.max(1, value));
}

async function enrichTopCandidates(
  userId: string,
  runId: number,
  brief: ResearchBrief,
  countryCode: string,
): Promise<number> {
  const candidates = await listResearchCandidates(userId, runId);
  const top = candidates.slice(0, enrichmentLimit());
  if (top.length === 0) return 0;
  const results = await enrichCandidatesBatch(
    top.map((candidate) => ({ fields: candidateToFields(candidate) })),
    countryCode,
    6,
  );
  let enriched = 0;
  for (let index = 0; index < top.length; index += 1) {
    const candidate = top[index];
    const result = results[index];
    if (!result) continue;
    const score = scoreCandidateByRules(result.fields, brief, {
      enrichment: result.enrichment,
      countryCode,
    });
    await updateResearchCandidateAfterEnrichment(
      userId,
      candidate.id,
      result.fields,
      score,
      result.enrichment,
    );
    enriched += 1;
  }
  return enriched;
}

/* --------------------------------- Qualification IA ------------------------ */

async function runQualificationInBackground(userId: string, runId: number): Promise<void> {
  try {
    const record = await getResearchRunRecord(userId, runId);
    if (!record) return;
    const initialCandidates = await listResearchCandidates(userId, runId);
    if (initialCandidates.length === 0) {
      await finishResearchQualificationRow(userId, runId, "rules", null);
      return;
    }

    let enrichedCount = 0;
    try {
      const profile = await getProfile(userId);
      enrichedCount = await enrichTopCandidates(
        userId,
        runId,
        record.brief,
        profile.countryCode || "33",
      );
    } catch {
      // L'échec de l'enrichissement ne bloque pas la qualification : les scores
      // par règles issus des données Apify restent valides.
    }
    const enrichmentNotice =
      enrichedCount > 0
        ? `${enrichedCount} candidat${enrichedCount > 1 ? "s" : ""} enrichi${enrichedCount > 1 ? "s" : ""} (site, email, téléphone).`
        : null;

    if (getAiBackend() === "demo") {
      await finishResearchQualificationRow(
        userId,
        runId,
        "rules",
        [enrichmentNotice, "Aucun fournisseur IA n'est configuré : les scores reposent sur les règles locales."]
          .filter(Boolean)
          .join(" "),
      );
      return;
    }

    const candidates = await listResearchCandidates(userId, runId);
    let consumedPeriod: string | null = null;
    try {
      const consumed = await consumeCounters(userId, { aiCredits: candidates.length });
      consumedPeriod = consumed.periodStart;
    } catch (error) {
      if (error instanceof BillingError) {
        await finishResearchQualificationRow(
          userId,
          runId,
          "rules",
          [enrichmentNotice, "Qualification IA non effectuée : crédits IA insuffisants sur votre offre. Scores calculés par les règles locales."]
            .filter(Boolean)
            .join(" "),
        );
        return;
      }
      throw error;
    }
    let result;
    try {
      result = await qualifyCandidatesWithAi(candidates, record.brief);
    } catch (error) {
      if (consumedPeriod) {
        await refundCounters(userId, consumedPeriod, { aiCredits: candidates.length });
      }
      throw error;
    }
    if (result.scores.size === 0 && consumedPeriod) {
      await refundCounters(userId, consumedPeriod, { aiCredits: candidates.length });
    }
    for (const [candidateId, score] of result.scores) {
      await updateResearchCandidateScore(userId, candidateId, {
        score: score.score,
        level: score.level,
        reason: score.reason,
        by: "ia",
        breakdown: score.breakdown,
      });
    }
    if (result.scores.size === 0) {
      await finishResearchQualificationRow(
        userId,
        runId,
        "rules",
        [
          enrichmentNotice,
          result.error
            ? `Qualification par IA indisponible : ${result.error} Scores calculés par les règles locales.`
            : "Qualification par IA indisponible : scores calculés par les règles locales.",
        ]
          .filter(Boolean)
          .join(" "),
      );
      return;
    }
    const notice = [
      enrichmentNotice,
      result.error
        ? `Qualification par IA partielle : ${result.error} Les autres candidats conservent le score par règles.`
        : null,
    ]
      .filter(Boolean)
      .join(" ");
    await finishResearchQualificationRow(userId, runId, "ia", notice || null);
  } catch (error) {
    const detail =
      error instanceof AiError || error instanceof Error ? error.message : "erreur inattendue";
    try {
      await finishResearchQualificationRow(
        userId,
        runId,
        "rules",
        `Qualification par IA indisponible : ${detail}. Scores calculés par les règles locales.`,
      );
    } catch {
      /* run supprimé entre-temps */
    }
  }
}

/* ----------------------------------- Import -------------------------------- */

function candidateToFields(candidate: ResearchCandidate): CandidateFields {
  return {
    name: candidate.name,
    sector: candidate.sector,
    city: candidate.city,
    address: candidate.address,
    phone: candidate.phone,
    email: candidate.email,
    website: candidate.website,
    facebook: candidate.facebook,
    linkedin: candidate.linkedin,
    instagram: candidate.instagram,
    rating: candidate.rating,
    reviewsCount: candidate.reviewsCount,
    followers: candidate.followers,
    description: candidate.description,
    sourceUrl: candidate.sourceUrl,
  };
}

export async function importResearchCandidates(
  userId: string,
  runId: number,
  candidateIds: number[],
): Promise<ResearchImportResponse> {
  const record = await requireRun(userId, runId);
  if (record.status === "running") {
    throw new ResearchError(
      "La recherche est en cours : attendez la fin avant d'importer des candidats.",
      409,
    );
  }

  const ids = Array.from(
    new Set(candidateIds.filter((id) => Number.isInteger(id) && id > 0)),
  );
  if (ids.length === 0) {
    throw new ResearchError("Sélectionnez au moins un candidat à importer.");
  }

  const candidates = await listResearchCandidates(userId, runId);
  const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
  const selected = ids
    .map((id) => byId.get(id))
    .filter((candidate): candidate is ResearchCandidate => Boolean(candidate));
  if (selected.length === 0) {
    throw new ResearchError("Aucun candidat valide sélectionné pour cette recherche.");
  }

  const countryCode = (await getProfile(userId)).countryCode || "33";
  const prospectKeys = new Map<string, number>();
  const registerProspect = (prospect: {
    id?: number;
    email: string;
    phone: string;
    name: string;
    city: string;
  }) => {
    if (prospect.id) {
      for (const key of prospectMatchKeys(
        { email: prospect.email, phone: prospect.phone, name: prospect.name, city: prospect.city },
        countryCode,
      )) {
        if (!prospectKeys.has(key)) prospectKeys.set(key, prospect.id);
      }
    }
  };
  for (const prospect of await listProspects(userId)) registerProspect(prospect);

  let imported = 0;
  let skipped = 0;
  const toCreate: ResearchCandidate[] = [];
  const pendingOwnerByKey = new Map<string, ResearchCandidate>();
  const duplicateLinks: { candidateId: number; owner: ResearchCandidate }[] = [];

  for (const candidate of selected) {
    if (candidate.importedProspectId) {
      skipped += 1;
      continue;
    }
    const fields = candidateToFields(candidate);
    const keys = candidateDedupeKeys(fields, countryCode).filter(
      (key) => key.startsWith("email:") || key.startsWith("phone:") || key.startsWith("name:"),
    );
    let matchId: number | null = null;
    for (const key of keys) {
      const hit = prospectKeys.get(key);
      if (hit) {
        matchId = hit;
        break;
      }
    }
    if (matchId) {
      await setResearchCandidateExisting(userId, candidate.id, matchId);
      skipped += 1;
      continue;
    }
    let owner: ResearchCandidate | undefined;
    for (const key of keys) {
      owner = pendingOwnerByKey.get(key);
      if (owner) break;
    }
    if (owner) {
      duplicateLinks.push({ candidateId: candidate.id, owner });
      skipped += 1;
      continue;
    }
    toCreate.push(candidate);
    for (const key of keys) pendingOwnerByKey.set(key, candidate);
  }

  // Vérifie la capacité globale avant toute création pour ne jamais importer à moitié.
  await assertProspectCapacity(userId, toCreate.length);

  const createdIdByCandidateId = new Map<number, number>();
  for (const candidate of toCreate) {
    const created = await createProspect(userId, {
      name: candidate.name,
      sector: candidate.sector,
      city: candidate.city,
      email: candidate.email,
      phone: candidate.phone,
      source: `Apify — ${RESEARCH_SOURCE_LABELS[candidate.source]}`,
      rating:
        candidate.rating !== null && candidate.rating >= 1 && candidate.rating <= 5
          ? Math.round(candidate.rating)
          : null,
      status: "Nouveau",
      description: candidate.description.slice(0, 2000),
    });
    registerProspect(created);
    createdIdByCandidateId.set(candidate.id, created.id);
    await setResearchCandidateImported(userId, candidate.id, created.id);
    imported += 1;
  }
  for (const link of duplicateLinks) {
    const createdId = createdIdByCandidateId.get(link.owner.id);
    if (createdId) await setResearchCandidateExisting(userId, link.candidateId, createdId);
  }

  return { imported, skipped, run: await getResearchRunDetail(userId, runId) };
}
