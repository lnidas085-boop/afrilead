import { parseJsonValue, query, nowIso, toIso, toIsoOrNull } from "../db";
import {
  RESEARCH_SOURCES,
  type ResearchBrief,
  type ResearchCandidate,
  type ResearchCandidateEnrichment,
  type ResearchCandidateLevel,
  type ResearchMessage,
  type ResearchMode,
  type ResearchQualificationStatus,
  type ResearchRunStatus,
  type ResearchRunSummary,
  type ResearchScoreBreakdown,
  type ResearchSource,
  type ResearchSourceRun,
  type ResearchSourceStatus,
} from "../types";
import { researchBriefSchema, type ResearchBriefMeta } from "./brief";
import type { CandidateFields } from "./normalize";

/* --------------------------------- Lignes ---------------------------------- */

type RunRow = {
  id: string | number;
  title: string;
  status: string;
  brief_json: unknown;
  meta_json: unknown;
  mode: string;
  qualification: string;
  qualification_by: string;
  qualification_notice: string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

type MessageRow = {
  id: string | number;
  run_id: string | number;
  role: string;
  content: string;
  created_at: Date | string;
};

type SourceRow = {
  id: string | number;
  run_id: string | number;
  source: string;
  actor_id: string;
  apify_run_id: string | null;
  dataset_id: string | null;
  status: string;
  error: string | null;
  item_count: string | number;
  input_json: unknown;
  started_at: Date | string | null;
  finished_at: Date | string | null;
};

type CandidateRow = {
  id: string | number;
  run_id: string | number;
  source: string;
  dedupe_key: string;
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
  rating: number | string | null;
  reviews_count: number | string | null;
  followers: number | string | null;
  description: string;
  source_url: string;
  score: number | string;
  level: string;
  score_reason: string;
  score_by: string;
  score_breakdown_json: unknown;
  enrichment_json: unknown;
  existing_prospect_id: string | number | null;
  imported_prospect_id: string | number | null;
  created_at: Date | string;
};

const RUN_STATUSES: ResearchRunStatus[] = ["framing", "ready", "running", "completed", "failed"];
const SOURCE_STATUSES: ResearchSourceStatus[] = ["pending", "running", "succeeded", "failed"];
const LEVELS: ResearchCandidateLevel[] = ["qualified", "review", "low"];

let candidateColumnsPromise: Promise<void> | null = null;

/** Ajoute à la demande les colonnes d'enrichissement et de score détaillé (idempotent). */
async function ensureResearchCandidateColumns(): Promise<void> {
  if (!candidateColumnsPromise) {
    candidateColumnsPromise = (async () => {
      await query(
        "ALTER TABLE research_candidates ADD COLUMN IF NOT EXISTS score_breakdown_json jsonb",
      );
      await query(
        "ALTER TABLE research_candidates ADD COLUMN IF NOT EXISTS enrichment_json jsonb",
      );
    })().catch((error) => {
      candidateColumnsPromise = null;
      throw error;
    });
  }
  await candidateColumnsPromise;
}

function parseBreakdown(raw: unknown): ResearchScoreBreakdown | null {
  const parsed = parseJsonValue<unknown>(raw, null);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Partial<ResearchScoreBreakdown>;
  if (!Array.isArray(record.criteria)) return null;
  return {
    total: Number(record.total ?? 0),
    criteria: record.criteria,
    disqualifiers: Array.isArray(record.disqualifiers) ? record.disqualifiers : [],
    strengths: Array.isArray(record.strengths) ? record.strengths : [],
    weaknesses: Array.isArray(record.weaknesses) ? record.weaknesses : [],
    ...(typeof record.aiAdjustment === "number" ? { aiAdjustment: record.aiAdjustment } : {}),
  };
}

function parseEnrichment(raw: unknown): ResearchCandidateEnrichment | null {
  const parsed = parseJsonValue<unknown>(raw, null);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Partial<ResearchCandidateEnrichment>;
  return {
    emailStatus: record.emailStatus ?? "unverified",
    emailDomain: record.emailDomain ?? "",
    emailMx: Boolean(record.emailMx),
    phoneStatus: record.phoneStatus ?? "unverified",
    phoneNormalized: record.phoneNormalized ?? "",
    siteStatus: record.siteStatus ?? "none",
    siteStatusCode: record.siteStatusCode ?? null,
    siteTitle: record.siteTitle ?? "",
    siteDescription: record.siteDescription ?? "",
    siteEmails: Array.isArray(record.siteEmails) ? record.siteEmails : [],
    sitePhones: Array.isArray(record.sitePhones) ? record.sitePhones : [],
    siteHasContactForm: Boolean(record.siteHasContactForm),
    checkedAt: record.checkedAt ?? "",
  };
}

const EMPTY_BRIEF: ResearchBrief = {
  sector: "",
  keywords: [],
  location: "",
  targetRoles: [],
  criteria: [],
  exclusions: [],
  sources: [...RESEARCH_SOURCES],
  maxResultsPerSource: 25,
};

function parseBrief(raw: unknown): ResearchBrief {
  const parsed = parseJsonValue<unknown>(raw, null);
  if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
    const result = researchBriefSchema.safeParse(parsed);
    if (result.success) return result.data;
  }
  return {
    ...EMPTY_BRIEF,
    keywords: [],
    targetRoles: [],
    criteria: [],
    exclusions: [],
    sources: [...RESEARCH_SOURCES],
  };
}

export type ResearchRunRecord = {
  id: number;
  title: string;
  status: ResearchRunStatus;
  brief: ResearchBrief;
  meta: ResearchBriefMeta;
  mode: ResearchMode;
  qualification: ResearchQualificationStatus;
  qualificationBy: "ia" | "rules" | "";
  qualificationNotice: string | null;
  createdAt: string;
  updatedAt: string;
};

function mapRun(row: RunRow): ResearchRunRecord {
  return {
    id: Number(row.id),
    title: row.title,
    status: (RUN_STATUSES.includes(row.status as ResearchRunStatus) ? row.status : "framing") as ResearchRunStatus,
    brief: parseBrief(row.brief_json),
    meta: parseJsonValue<ResearchBriefMeta>(row.meta_json, {}),
    mode: row.mode === "ia" ? "ia" : "local",
    qualification: (["none", "pending", "done"].includes(row.qualification)
      ? row.qualification
      : "none") as ResearchQualificationStatus,
    qualificationBy: row.qualification_by === "ia" || row.qualification_by === "rules" ? row.qualification_by : "",
    qualificationNotice: row.qualification_notice,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

/* ---------------------------------- Runs ----------------------------------- */

export async function createResearchRunRow(
  userId: string,
  brief: ResearchBrief,
  title = "Nouvelle recherche",
): Promise<number> {
  const now = nowIso();
  const rows = await query<{ id: string | number }>(
    `INSERT INTO research_runs (user_id, title, status, brief_json, meta_json, mode, qualification, qualification_by, qualification_notice, created_at, updated_at)
     VALUES ($1, $2, 'framing', $3::jsonb, '{}'::jsonb, 'local', 'none', '', NULL, $4, $5)
     RETURNING id`,
    [userId, title, JSON.stringify(brief), now, now],
  );
  return Number(rows[0].id);
}

export async function getResearchRunRecord(
  userId: string,
  id: number,
): Promise<ResearchRunRecord | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const rows = await query<RunRow>(
    "SELECT * FROM research_runs WHERE user_id = $1 AND id = $2",
    [userId, id],
  );
  return rows[0] ? mapRun(rows[0]) : null;
}

export async function listResearchRunSummaries(userId: string): Promise<ResearchRunSummary[]> {
  const rows = await query<RunRow & { candidate_count: string | number }>(
    `SELECT r.*, (SELECT COUNT(*) FROM research_candidates c WHERE c.run_id = r.id) AS candidate_count
     FROM research_runs r
     WHERE r.user_id = $1
     ORDER BY r.updated_at DESC, r.id DESC`,
    [userId],
  );
  return rows.map((row) => {
    const run = mapRun(row);
    return {
      id: run.id,
      title: run.title,
      status: run.status,
      sector: run.brief.sector,
      location: run.brief.location,
      createdAt: run.createdAt,
      updatedAt: run.updatedAt,
      candidateCount: Number(row.candidate_count ?? 0),
    };
  });
}

export async function updateResearchRunBriefRow(
  userId: string,
  id: number,
  brief: ResearchBrief,
): Promise<void> {
  await query(
    "UPDATE research_runs SET brief_json = $3::jsonb, updated_at = $4 WHERE user_id = $1 AND id = $2",
    [userId, id, JSON.stringify(brief), nowIso()],
  );
}

export async function updateResearchRunMetaRow(
  userId: string,
  id: number,
  meta: ResearchBriefMeta,
): Promise<void> {
  await query(
    "UPDATE research_runs SET meta_json = $3::jsonb, updated_at = $4 WHERE user_id = $1 AND id = $2",
    [userId, id, JSON.stringify(meta), nowIso()],
  );
}

export async function updateResearchRunFields(
  userId: string,
  id: number,
  fields: {
    title?: string;
    status?: ResearchRunStatus;
    mode?: ResearchMode;
    qualification?: ResearchQualificationStatus;
    qualificationBy?: "ia" | "rules" | "";
    qualificationNotice?: string | null;
  },
): Promise<void> {
  const columns: string[] = [];
  const values: (string | null)[] = [];
  const add = (column: string, value: string | null) => {
    values.push(value);
    columns.push(`${column} = $${values.length + 2}`);
  };
  if (fields.title !== undefined) add("title", fields.title);
  if (fields.status !== undefined) add("status", fields.status);
  if (fields.mode !== undefined) add("mode", fields.mode);
  if (fields.qualification !== undefined) add("qualification", fields.qualification);
  if (fields.qualificationBy !== undefined) add("qualification_by", fields.qualificationBy);
  if (fields.qualificationNotice !== undefined) add("qualification_notice", fields.qualificationNotice);
  if (columns.length === 0) return;
  values.push(nowIso());
  columns.push(`updated_at = $${values.length + 2}`);
  await query(
    `UPDATE research_runs SET ${columns.join(", ")} WHERE user_id = $1 AND id = $2`,
    [userId, id, ...values],
  );
}

export async function deleteResearchRunRow(userId: string, id: number): Promise<boolean> {
  const rows = await query(
    "DELETE FROM research_runs WHERE user_id = $1 AND id = $2 RETURNING id",
    [userId, id],
  );
  return rows.length > 0;
}

/* -------------------------------- Messages --------------------------------- */

function mapMessage(row: MessageRow): ResearchMessage {
  return {
    id: Number(row.id),
    runId: Number(row.run_id),
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
    createdAt: toIso(row.created_at),
  };
}

export async function listResearchMessages(userId: string, runId: number): Promise<ResearchMessage[]> {
  const rows = await query<MessageRow>(
    "SELECT * FROM research_messages WHERE user_id = $1 AND run_id = $2 ORDER BY id ASC",
    [userId, runId],
  );
  return rows.map(mapMessage);
}

export async function addResearchMessageRow(
  userId: string,
  runId: number,
  role: ResearchMessage["role"],
  content: string,
): Promise<ResearchMessage> {
  const now = nowIso();
  const rows = await query<MessageRow>(
    "INSERT INTO research_messages (user_id, run_id, role, content, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING *",
    [userId, runId, role, content, now],
  );
  await query("UPDATE research_runs SET updated_at = $3 WHERE user_id = $1 AND id = $2", [
    userId,
    runId,
    now,
  ]);
  return mapMessage(rows[0]);
}

/* --------------------------------- Sources --------------------------------- */

function mapSource(row: SourceRow): ResearchSourceRun {
  return {
    id: Number(row.id),
    runId: Number(row.run_id),
    source: (RESEARCH_SOURCES.includes(row.source as ResearchSource) ? row.source : "web") as ResearchSource,
    actorId: row.actor_id,
    apifyRunId: row.apify_run_id,
    datasetId: row.dataset_id,
    status: (SOURCE_STATUSES.includes(row.status as ResearchSourceStatus)
      ? row.status
      : "pending") as ResearchSourceStatus,
    error: row.error,
    itemCount: Number(row.item_count ?? 0),
    startedAt: toIsoOrNull(row.started_at),
    finishedAt: toIsoOrNull(row.finished_at),
  };
}

export async function listResearchSources(userId: string, runId: number): Promise<ResearchSourceRun[]> {
  const rows = await query<SourceRow>(
    "SELECT * FROM research_sources WHERE user_id = $1 AND run_id = $2 ORDER BY id ASC",
    [userId, runId],
  );
  return rows.map(mapSource);
}

export type NewSourceRun = {
  source: ResearchSource;
  actorId: string;
  input: Record<string, unknown>;
};

export async function replaceResearchSources(
  userId: string,
  runId: number,
  sources: NewSourceRun[],
): Promise<void> {
  await query("DELETE FROM research_sources WHERE user_id = $1 AND run_id = $2", [userId, runId]);
  for (const entry of sources) {
    await query(
      `INSERT INTO research_sources (user_id, run_id, source, actor_id, status, input_json)
       VALUES ($1, $2, $3, $4, 'pending', $5::jsonb)`,
      [userId, runId, entry.source, entry.actorId, JSON.stringify(entry.input)],
    );
  }
}

export async function updateResearchSourceRow(
  userId: string,
  id: number,
  fields: {
    apifyRunId?: string | null;
    datasetId?: string | null;
    status?: ResearchSourceStatus;
    error?: string | null;
    itemCount?: number;
    startedAt?: string | null;
    finishedAt?: string | null;
  },
): Promise<void> {
  const columns: string[] = [];
  const values: (string | number | null)[] = [];
  const add = (column: string, value: string | number | null) => {
    values.push(value);
    columns.push(`${column} = $${values.length + 2}`);
  };
  if (fields.apifyRunId !== undefined) add("apify_run_id", fields.apifyRunId);
  if (fields.datasetId !== undefined) add("dataset_id", fields.datasetId);
  if (fields.status !== undefined) add("status", fields.status);
  if (fields.error !== undefined) add("error", fields.error);
  if (fields.itemCount !== undefined) add("item_count", fields.itemCount);
  if (fields.startedAt !== undefined) add("started_at", fields.startedAt);
  if (fields.finishedAt !== undefined) add("finished_at", fields.finishedAt);
  if (columns.length === 0) return;
  await query(
    `UPDATE research_sources SET ${columns.join(", ")} WHERE user_id = $1 AND id = $2`,
    [userId, id, ...values],
  );
}

/* ------------------------------- Candidats --------------------------------- */

function mapCandidate(row: CandidateRow): ResearchCandidate {
  return {
    id: Number(row.id),
    runId: Number(row.run_id),
    source: (RESEARCH_SOURCES.includes(row.source as ResearchSource) ? row.source : "web") as ResearchSource,
    name: row.name,
    sector: row.sector,
    city: row.city,
    address: row.address,
    phone: row.phone,
    email: row.email,
    website: row.website,
    facebook: row.facebook,
    linkedin: row.linkedin,
    instagram: row.instagram,
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    reviewsCount: row.reviews_count === null || row.reviews_count === undefined ? null : Number(row.reviews_count),
    followers: row.followers === null || row.followers === undefined ? null : Number(row.followers),
    description: row.description,
    sourceUrl: row.source_url,
    score: Number(row.score ?? 0),
    level: (LEVELS.includes(row.level as ResearchCandidateLevel) ? row.level : "low") as ResearchCandidateLevel,
    scoreReason: row.score_reason,
    scoreBy: row.score_by === "ia" ? "ia" : "rules",
    scoreBreakdown: parseBreakdown(row.score_breakdown_json),
    enrichment: parseEnrichment(row.enrichment_json),
    existingProspectId:
      row.existing_prospect_id === null || row.existing_prospect_id === undefined
        ? null
        : Number(row.existing_prospect_id),
    importedProspectId:
      row.imported_prospect_id === null || row.imported_prospect_id === undefined
        ? null
        : Number(row.imported_prospect_id),
    createdAt: toIso(row.created_at),
  };
}

export type ResearchCandidateFieldsRecord = {
  id: number;
  source: ResearchSource;
  dedupeKey: string;
  fields: CandidateFields;
  existingProspectId: number | null;
  importedProspectId: number | null;
};

export async function listResearchCandidateFieldsRecords(
  userId: string,
  runId: number,
): Promise<ResearchCandidateFieldsRecord[]> {
  await ensureResearchCandidateColumns();
  const rows = await query<CandidateRow>(
    "SELECT * FROM research_candidates WHERE user_id = $1 AND run_id = $2 ORDER BY id ASC",
    [userId, runId],
  );
  return rows.map((row) => ({
    id: Number(row.id),
    source: (RESEARCH_SOURCES.includes(row.source as ResearchSource) ? row.source : "web") as ResearchSource,
    dedupeKey: row.dedupe_key,
    fields: {
      name: row.name,
      sector: row.sector,
      city: row.city,
      address: row.address,
      phone: row.phone,
      email: row.email,
      website: row.website,
      facebook: row.facebook,
      linkedin: row.linkedin,
      instagram: row.instagram,
      rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
      reviewsCount:
        row.reviews_count === null || row.reviews_count === undefined ? null : Number(row.reviews_count),
      followers: row.followers === null || row.followers === undefined ? null : Number(row.followers),
      description: row.description,
      sourceUrl: row.source_url,
    },
    existingProspectId:
      row.existing_prospect_id === null || row.existing_prospect_id === undefined
        ? null
        : Number(row.existing_prospect_id),
    importedProspectId:
      row.imported_prospect_id === null || row.imported_prospect_id === undefined
        ? null
        : Number(row.imported_prospect_id),
  }));
}

export async function clearResearchRunResults(userId: string, runId: number): Promise<void> {
  await query("DELETE FROM research_candidates WHERE user_id = $1 AND run_id = $2", [userId, runId]);
  await query("DELETE FROM research_sources WHERE user_id = $1 AND run_id = $2", [userId, runId]);
}

export async function listResearchCandidates(
  userId: string,
  runId: number,
): Promise<ResearchCandidate[]> {
  await ensureResearchCandidateColumns();
  const rows = await query<CandidateRow>(
    "SELECT * FROM research_candidates WHERE user_id = $1 AND run_id = $2 ORDER BY score DESC, id ASC",
    [userId, runId],
  );
  return rows.map(mapCandidate);
}

export type RuleScorePayload = {
  score: number;
  level: ResearchCandidateLevel;
  reason: string;
  breakdown?: ResearchScoreBreakdown | null;
};

export async function insertResearchCandidate(
  userId: string,
  runId: number,
  source: ResearchSource,
  dedupeKey: string,
  fields: CandidateFields,
  score: RuleScorePayload,
  existingProspectId: number | null,
): Promise<ResearchCandidate> {
  await ensureResearchCandidateColumns();
  const rows = await query<CandidateRow>(
    `INSERT INTO research_candidates (
       user_id, run_id, source, dedupe_key, name, sector, city, address, phone, email, website,
       facebook, linkedin, instagram, rating, reviews_count, followers, description, source_url,
       score, level, score_reason, score_by, score_breakdown_json, enrichment_json,
       existing_prospect_id, imported_prospect_id, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19,
       $20, $21, $22, 'rules', $23::jsonb, NULL, $24, NULL, $25)
     RETURNING *`,
    [
      userId,
      runId,
      source,
      dedupeKey,
      fields.name,
      fields.sector,
      fields.city,
      fields.address,
      fields.phone,
      fields.email,
      fields.website,
      fields.facebook,
      fields.linkedin,
      fields.instagram,
      fields.rating,
      fields.reviewsCount,
      fields.followers,
      fields.description,
      fields.sourceUrl,
      score.score,
      score.level,
      score.reason,
      score.breakdown ? JSON.stringify(score.breakdown) : null,
      existingProspectId,
      nowIso(),
    ],
  );
  return mapCandidate(rows[0]);
}

export async function updateResearchCandidateContent(
  userId: string,
  id: number,
  dedupeKey: string,
  fields: CandidateFields,
  score: RuleScorePayload,
  existingProspectId: number | null,
): Promise<void> {
  await ensureResearchCandidateColumns();
  await query(
    `UPDATE research_candidates SET
       dedupe_key = $3, name = $4, sector = $5, city = $6, address = $7, phone = $8, email = $9, website = $10,
       facebook = $11, linkedin = $12, instagram = $13, rating = $14, reviews_count = $15, followers = $16,
       description = $17, source_url = $18, score = $19, level = $20, score_reason = $21, score_by = 'rules',
       score_breakdown_json = $22::jsonb, existing_prospect_id = $23
     WHERE user_id = $1 AND id = $2`,
    [
      userId,
      id,
      dedupeKey,
      fields.name,
      fields.sector,
      fields.city,
      fields.address,
      fields.phone,
      fields.email,
      fields.website,
      fields.facebook,
      fields.linkedin,
      fields.instagram,
      fields.rating,
      fields.reviewsCount,
      fields.followers,
      fields.description,
      fields.sourceUrl,
      score.score,
      score.level,
      score.reason,
      score.breakdown ? JSON.stringify(score.breakdown) : null,
      existingProspectId,
    ],
  );
}

/** Met à jour un candidat enrichi (site/email/téléphone) et son score par règles. */
export async function updateResearchCandidateAfterEnrichment(
  userId: string,
  id: number,
  fields: CandidateFields,
  score: RuleScorePayload,
  enrichment: ResearchCandidateEnrichment,
): Promise<void> {
  await ensureResearchCandidateColumns();
  await query(
    `UPDATE research_candidates SET
       phone = $3, email = $4, website = $5, facebook = $6, linkedin = $7, instagram = $8,
       description = $9, score = $10, level = $11, score_reason = $12, score_by = 'rules',
       score_breakdown_json = $13::jsonb, enrichment_json = $14::jsonb
     WHERE user_id = $1 AND id = $2`,
    [
      userId,
      id,
      fields.phone,
      fields.email,
      fields.website,
      fields.facebook,
      fields.linkedin,
      fields.instagram,
      fields.description,
      score.score,
      score.level,
      score.reason,
      score.breakdown ? JSON.stringify(score.breakdown) : null,
      JSON.stringify(enrichment),
    ],
  );
}

export async function updateResearchCandidateScore(
  userId: string,
  id: number,
  score: {
    score: number;
    level: ResearchCandidateLevel;
    reason: string;
    by: "ia" | "rules";
    breakdown?: ResearchScoreBreakdown | null;
  },
): Promise<void> {
  await ensureResearchCandidateColumns();
  await query(
    `UPDATE research_candidates
     SET score = $3, level = $4, score_reason = $5, score_by = $6,
         score_breakdown_json = COALESCE($7::jsonb, score_breakdown_json)
     WHERE user_id = $1 AND id = $2`,
    [
      userId,
      id,
      score.score,
      score.level,
      score.reason,
      score.by,
      score.breakdown ? JSON.stringify(score.breakdown) : null,
    ],
  );
}

export async function setResearchCandidateImported(
  userId: string,
  id: number,
  prospectId: number,
): Promise<void> {
  await query(
    "UPDATE research_candidates SET imported_prospect_id = $3 WHERE user_id = $1 AND id = $2",
    [userId, id, prospectId],
  );
}

export async function setResearchCandidateExisting(
  userId: string,
  id: number,
  prospectId: number,
): Promise<void> {
  await query(
    "UPDATE research_candidates SET existing_prospect_id = $3 WHERE user_id = $1 AND id = $2",
    [userId, id, prospectId],
  );
}

/* --------------------------- Claim de qualification ------------------------ */

/**
 * Réserve atomiquement la qualification d'un run. Retourne true au premier
 * appelant ; un état « pending » trop ancien (requête interrompue) peut être
 * repris après le délai indiqué.
 */
export async function claimResearchQualification(
  userId: string,
  runId: number,
  staleAfterMs: number,
): Promise<boolean> {
  const now = nowIso();
  const staleBefore = new Date(Date.now() - staleAfterMs).toISOString();
  const rows = await query(
    `UPDATE research_runs SET qualification = 'pending', qualification_by = '', qualification_notice = NULL, updated_at = $3
     WHERE user_id = $1 AND id = $2 AND (qualification = 'none' OR (qualification = 'pending' AND updated_at < $4))
     RETURNING id`,
    [userId, runId, now, staleBefore],
  );
  return rows.length === 1;
}

/** Marque une qualification comme terminée (scores par règles ou IA). */
export async function finishResearchQualificationRow(
  userId: string,
  runId: number,
  by: "ia" | "rules",
  notice: string | null,
): Promise<void> {
  await query(
    "UPDATE research_runs SET qualification = 'done', qualification_by = $3, qualification_notice = $4, updated_at = $5 WHERE user_id = $1 AND id = $2",
    [userId, runId, by, notice, nowIso()],
  );
}
