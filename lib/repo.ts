import { parseJsonValue, query, nowIso, toIso } from "./db";
import { assertProspectCapacity } from "./billing-service";
import { isValidEmail } from "./links";
import { normalizePhone, phoneKey } from "./phone";
import { resolveStatus, type ImportPayloadRow } from "./csv-import";
import type { InstructionsInput, ProfileInput } from "./schemas";
import type {
  AiModelPreference,
  ChatMessage,
  ChatThread,
  Draft,
  ImportReport,
  ImportRowResult,
  Instructions,
  Profile,
  Prospect,
  ProspectInput,
  ProspectStatus,
} from "./types";
import { STATUSES } from "./types";

/* ---------------------------------- Profil --------------------------------- */

type ProfileRow = {
  company_name: string;
  activity: string;
  offer: string;
  value_props: string;
  zone: string;
  tone: string;
  website: string;
  email: string;
  phone: string;
  signature: string;
  country_code: string;
  updated_at: Date | string;
};

function mapProfile(row: ProfileRow): Profile {
  return {
    companyName: row.company_name,
    activity: row.activity,
    offer: row.offer,
    valueProps: row.value_props,
    zone: row.zone,
    tone: row.tone,
    website: row.website,
    email: row.email,
    phone: row.phone,
    signature: row.signature,
    countryCode: row.country_code || "33",
    updatedAt: toIso(row.updated_at),
  };
}

export async function getProfile(userId: string): Promise<Profile> {
  const rows = await query<ProfileRow>(
    `WITH ins AS (
       INSERT INTO profile (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING *
     )
     SELECT * FROM ins
     UNION ALL
     SELECT * FROM profile WHERE user_id = $1
     LIMIT 1`,
    [userId],
  );
  return mapProfile(rows[0]);
}

export async function saveProfile(userId: string, input: ProfileInput): Promise<Profile> {
  await query(
    `INSERT INTO profile (user_id, company_name, activity, offer, value_props, zone, tone,
       website, email, phone, signature, country_code, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (user_id) DO UPDATE SET
       company_name = EXCLUDED.company_name,
       activity = EXCLUDED.activity,
       offer = EXCLUDED.offer,
       value_props = EXCLUDED.value_props,
       zone = EXCLUDED.zone,
       tone = EXCLUDED.tone,
       website = EXCLUDED.website,
       email = EXCLUDED.email,
       phone = EXCLUDED.phone,
       signature = EXCLUDED.signature,
       country_code = EXCLUDED.country_code,
       updated_at = EXCLUDED.updated_at`,
    [
      userId,
      input.companyName,
      input.activity,
      input.offer,
      input.valueProps,
      input.zone,
      input.tone,
      input.website,
      input.email,
      input.phone,
      input.signature,
      input.countryCode,
      nowIso(),
    ],
  );
  return getProfile(userId);
}

/* ------------------------------ Instructions ------------------------------- */

type InstructionsRow = {
  content: string;
  email_length: string;
  whatsapp_length: string;
  include_signature: boolean;
  language: string;
  updated_at: Date | string;
};

function mapInstructions(row: InstructionsRow): Instructions {
  return {
    content: row.content,
    emailLength: (["court", "moyen", "long"].includes(row.email_length)
      ? row.email_length
      : "moyen") as Instructions["emailLength"],
    whatsappLength: (["tres_court", "court", "moyen"].includes(row.whatsapp_length)
      ? row.whatsapp_length
      : "court") as Instructions["whatsappLength"],
    includeSignature: Boolean(row.include_signature),
    language: row.language || "Français",
    updatedAt: toIso(row.updated_at),
  };
}

export async function getInstructions(userId: string): Promise<Instructions> {
  const rows = await query<InstructionsRow>(
    `WITH ins AS (
       INSERT INTO instructions (user_id) VALUES ($1)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING *
     )
     SELECT * FROM ins
     UNION ALL
     SELECT * FROM instructions WHERE user_id = $1
     LIMIT 1`,
    [userId],
  );
  return mapInstructions(rows[0]);
}

export async function saveInstructions(userId: string, input: InstructionsInput): Promise<Instructions> {
  await query(
    `INSERT INTO instructions (user_id, content, email_length, whatsapp_length, include_signature, language, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id) DO UPDATE SET
       content = EXCLUDED.content,
       email_length = EXCLUDED.email_length,
       whatsapp_length = EXCLUDED.whatsapp_length,
       include_signature = EXCLUDED.include_signature,
       language = EXCLUDED.language,
       updated_at = EXCLUDED.updated_at`,
    [
      userId,
      input.content,
      input.emailLength,
      input.whatsappLength,
      input.includeSignature,
      input.language,
      nowIso(),
    ],
  );
  return getInstructions(userId);
}

/* --------------------------------- Prospects ------------------------------- */

type ProspectRow = {
  id: string | number;
  name: string;
  sector: string;
  city: string;
  email: string;
  phone: string;
  source: string;
  rating: number | string | null;
  status: string;
  description: string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

function mapProspect(row: ProspectRow): Prospect {
  return {
    id: Number(row.id),
    name: row.name,
    sector: row.sector,
    city: row.city,
    email: row.email,
    phone: row.phone,
    source: row.source,
    rating: row.rating === null || row.rating === undefined ? null : Number(row.rating),
    status: (STATUSES as readonly string[]).includes(row.status)
      ? (row.status as ProspectStatus)
      : "Nouveau",
    description: row.description ?? "",
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function listProspects(userId: string): Promise<Prospect[]> {
  const rows = await query<ProspectRow>(
    "SELECT * FROM prospects WHERE user_id = $1 ORDER BY updated_at DESC, id DESC",
    [userId],
  );
  return rows.map(mapProspect);
}

export async function getProspect(userId: string, id: number): Promise<Prospect | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const rows = await query<ProspectRow>(
    "SELECT * FROM prospects WHERE user_id = $1 AND id = $2",
    [userId, id],
  );
  return rows[0] ? mapProspect(rows[0]) : null;
}

export async function createProspect(
  userId: string,
  input: ProspectInput & { description?: string },
): Promise<Prospect> {
  await assertProspectCapacity(userId, 1);
  const now = nowIso();
  const rows = await query<ProspectRow>(
    `INSERT INTO prospects (user_id, name, sector, city, email, phone, source, rating, status, description, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
     RETURNING *`,
    [
      userId,
      input.name,
      input.sector,
      input.city,
      input.email,
      input.phone,
      input.source,
      input.rating,
      input.status,
      (input.description ?? "").slice(0, 4000),
      now,
      now,
    ],
  );
  if (!rows[0]) throw new Error("Impossible de créer le prospect");
  return mapProspect(rows[0]);
}

export async function updateProspectDescription(
  userId: string,
  id: number,
  description: string,
): Promise<Prospect | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const rows = await query<ProspectRow>(
    `UPDATE prospects SET description = $3, updated_at = $4
     WHERE user_id = $1 AND id = $2
     RETURNING *`,
    [userId, id, description.slice(0, 4000), nowIso()],
  );
  return rows[0] ? mapProspect(rows[0]) : null;
}

export async function updateProspect(
  userId: string,
  id: number,
  input: ProspectInput,
): Promise<Prospect | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const rows = await query<ProspectRow>(
    `UPDATE prospects SET
       name = $3, sector = $4, city = $5, email = $6, phone = $7, source = $8,
       rating = $9, status = $10, updated_at = $11
     WHERE user_id = $1 AND id = $2
     RETURNING *`,
    [
      userId,
      id,
      input.name,
      input.sector,
      input.city,
      input.email,
      input.phone,
      input.source,
      input.rating,
      input.status,
      nowIso(),
    ],
  );
  return rows[0] ? mapProspect(rows[0]) : null;
}

export async function deleteProspect(userId: string, id: number): Promise<boolean> {
  if (!Number.isInteger(id) || id <= 0) return false;
  const rows = await query("DELETE FROM prospects WHERE user_id = $1 AND id = $2 RETURNING id", [
    userId,
    id,
  ]);
  return rows.length > 0;
}

/** Supprime plusieurs prospects de l'utilisateur (et leurs brouillons en cascade). */
export async function deleteProspects(userId: string, ids: number[]): Promise<number> {
  const valid = Array.from(
    new Set(ids.filter((id) => Number.isInteger(id) && id > 0 && Number.isSafeInteger(id))),
  ).slice(0, 500);
  if (valid.length === 0) return 0;
  const rows = await query(
    "DELETE FROM prospects WHERE user_id = $1 AND id = ANY($2::int[]) RETURNING id",
    [userId, valid],
  );
  return rows.length;
}

/* ---------------------------------- Brouillons ----------------------------- */

type DraftRow = {
  prospect_id: string | number;
  subject: string;
  email_body: string;
  whatsapp_message: string;
  generated_by: string;
  updated_at: Date | string;
};

function mapDraft(row: DraftRow): Draft {
  return {
    prospectId: Number(row.prospect_id),
    subject: row.subject,
    emailBody: row.email_body,
    whatsappMessage: row.whatsapp_message,
    generatedBy: (["ia", "demo", "manuel"].includes(row.generated_by)
      ? row.generated_by
      : "ia") as Draft["generatedBy"],
    updatedAt: toIso(row.updated_at),
  };
}

export async function getDraft(userId: string, prospectId: number): Promise<Draft | null> {
  const rows = await query<DraftRow>(
    "SELECT * FROM drafts WHERE user_id = $1 AND prospect_id = $2",
    [userId, prospectId],
  );
  return rows[0] ? mapDraft(rows[0]) : null;
}

/** Tous les brouillons de l'utilisateur, indexés par identifiant de prospect. */
export async function listDraftsByProspect(userId: string): Promise<Map<number, Draft>> {
  const rows = await query<DraftRow>("SELECT * FROM drafts WHERE user_id = $1", [userId]);
  return new Map(rows.map((row) => [Number(row.prospect_id), mapDraft(row)]));
}

export async function saveDraft(
  userId: string,
  prospectId: number,
  content: { subject: string; emailBody: string; whatsappMessage: string },
  generatedBy: Draft["generatedBy"],
): Promise<Draft> {
  const rows = await query<DraftRow>(
    `INSERT INTO drafts (user_id, prospect_id, subject, email_body, whatsapp_message, generated_by, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (prospect_id) DO UPDATE SET
       subject = EXCLUDED.subject,
       email_body = EXCLUDED.email_body,
       whatsapp_message = EXCLUDED.whatsapp_message,
       generated_by = EXCLUDED.generated_by,
       updated_at = EXCLUDED.updated_at
     RETURNING *`,
    [userId, prospectId, content.subject, content.emailBody, content.whatsappMessage, generatedBy, nowIso()],
  );
  if (!rows[0]) throw new Error("Impossible d'enregistrer le brouillon");
  return mapDraft(rows[0]);
}

/* ----------------------------------- Import -------------------------------- */

export async function importProspects(userId: string, rows: ImportPayloadRow[]): Promise<ImportReport> {
  const profile = await getProfile(userId);
  const countryCode = profile.countryCode || "33";

  const existing = await query<{ email: string; phone: string }>(
    "SELECT email, phone FROM prospects WHERE user_id = $1",
    [userId],
  );
  const emailKeys = new Set<string>();
  const phoneKeys = new Set<string>();
  for (const row of existing) {
    if (row.email) emailKeys.add(row.email.trim().toLowerCase());
    const key = phoneKey(row.phone, countryCode);
    if (key) phoneKeys.add(key);
  }

  type PendingOperation =
    | { kind: "detail"; detail: ImportRowResult }
    | {
        kind: "insert";
        emailKey: string;
        phoneKey: string;
        values: {
          name: string;
          sector: string;
          city: string;
          email: string;
          phone: string;
          source: string;
          rating: number | null;
          status: string;
        };
        detail: ImportRowResult;
      };

  const operations: PendingOperation[] = [];
  let duplicates = 0;
  let invalid = 0;
  let insertCount = 0;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const line = index + 2;
    const name = (row.name ?? "").trim().slice(0, 200);
    if (!name) {
      invalid += 1;
      operations.push({ kind: "detail", detail: { line, name: "", outcome: "invalid", message: "Nom manquant." } });
      continue;
    }

    const notes: string[] = [];

    let email = (row.email ?? "").trim();
    if (email && !isValidEmail(email)) {
      notes.push(`Email invalide ignoré (« ${email} »).`);
      email = "";
    } else {
      email = email.toLowerCase();
    }

    const phone = (row.phone ?? "").trim();
    if (phone && !normalizePhone(phone, countryCode)) {
      notes.push("Téléphone non reconnu : à vérifier avant l'envoi WhatsApp.");
    }

    let rating: number | null = null;
    if (row.rating !== null && row.rating !== undefined) {
      const n = Number(row.rating);
      if (Number.isInteger(n) && n >= 1 && n <= 5) rating = n;
      else notes.push("Note invalide ignorée (attendu : 1 à 5).");
    }

    const status = resolveStatus(row.status ?? "").status;

    const emailKey = email ? email.toLowerCase() : "";
    const pKey = phone ? phoneKey(phone, countryCode) : "";
    if ((emailKey && emailKeys.has(emailKey)) || (pKey && phoneKeys.has(pKey))) {
      duplicates += 1;
      operations.push({
        kind: "detail",
        detail: {
          line,
          name,
          outcome: "duplicate",
          message: emailKey && emailKeys.has(emailKey) ? "Email déjà présent." : "Téléphone déjà présent.",
        },
      });
      continue;
    }

    if (emailKey) emailKeys.add(emailKey);
    if (pKey) phoneKeys.add(pKey);
    insertCount += 1;
    operations.push({
      kind: "insert",
      emailKey,
      phoneKey: pKey,
      values: {
        name,
        sector: (row.sector ?? "").trim().slice(0, 200),
        city: (row.city ?? "").trim().slice(0, 150),
        email,
        phone,
        source: (row.source ?? "").trim().slice(0, 200),
        rating,
        status,
      },
      detail: {
        line,
        name,
        outcome: "imported",
        message: notes.length ? notes.join(" ") : undefined,
      },
    });
  }

  // Vérifie la capacité globale avant toute insertion pour ne jamais importer à moitié.
  await assertProspectCapacity(userId, insertCount);

  const details: ImportRowResult[] = [];
  let imported = 0;
  for (const operation of operations) {
    if (operation.kind === "detail") {
      details.push(operation.detail);
      continue;
    }
    const now = nowIso();
    const values = operation.values;
    await query(
      `INSERT INTO prospects (user_id, name, sector, city, email, phone, source, rating, status, created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [
        userId,
        values.name,
        values.sector,
        values.city,
        values.email,
        values.phone,
        values.source,
        values.rating,
        values.status,
        now,
        now,
      ],
    );
    imported += 1;
    details.push(operation.detail);
  }

  return { imported, duplicates, invalid, details };
}

export async function countDrafts(userId: string): Promise<number> {
  const rows = await query<{ count: string | number }>(
    "SELECT COUNT(*) AS count FROM drafts WHERE user_id = $1",
    [userId],
  );
  return Number(rows[0]?.count ?? 0);
}

/* --------------------------------- Assistant IA ---------------------------- */

const DEFAULT_THREAD_TITLE = "Nouvelle discussion";

type ChatThreadRow = {
  id: string | number;
  title: string;
  created_at: Date | string;
  updated_at: Date | string;
  preview: string | null;
  message_count: string | number;
};

/** Aperçu texte brut d'un message : retire le balisage Markdown et compacte les espaces. */
function toPreview(raw: string | null): string | null {
  if (!raw) return null;
  const text = raw
    .replace(/```[a-zA-Z0-9-]*\n?/g, " ")
    .replace(/`([^`\n]*)`/g, "$1")
    .replace(/\*\*([^*\n]+)\*\*/g, "$1")
    .replace(/\[([^\]\n]+)\]\([^)\n]*\)/g, "$1")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return null;
  return text.length > 160 ? `${text.slice(0, 159).trimEnd()}…` : text;
}

function mapChatThread(row: ChatThreadRow): ChatThread {
  return {
    id: Number(row.id),
    title: row.title || DEFAULT_THREAD_TITLE,
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
    preview: toPreview(row.preview),
    messageCount: Number(row.message_count ?? 0),
  };
}

const THREAD_SELECT = `
  SELECT t.id, t.title, t.created_at, t.updated_at,
    (SELECT content FROM chat_messages m WHERE m.thread_id = t.id ORDER BY m.id DESC LIMIT 1) AS preview,
    (SELECT COUNT(*) FROM chat_messages m WHERE m.thread_id = t.id) AS message_count
  FROM chat_threads t`;

export async function listChatThreads(userId: string): Promise<ChatThread[]> {
  const rows = await query<ChatThreadRow>(
    `${THREAD_SELECT} WHERE t.user_id = $1 ORDER BY t.updated_at DESC, t.id DESC`,
    [userId],
  );
  return rows.map(mapChatThread);
}

export async function getChatThread(userId: string, id: number): Promise<ChatThread | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const rows = await query<ChatThreadRow>(
    `${THREAD_SELECT} WHERE t.user_id = $1 AND t.id = $2`,
    [userId, id],
  );
  return rows[0] ? mapChatThread(rows[0]) : null;
}

export async function createChatThread(
  userId: string,
  title = DEFAULT_THREAD_TITLE,
): Promise<ChatThread> {
  const now = nowIso();
  const cleanTitle = title.trim().slice(0, 90) || DEFAULT_THREAD_TITLE;
  const rows = await query<{ id: string | number }>(
    "INSERT INTO chat_threads (user_id, title, created_at, updated_at) VALUES ($1, $2, $3, $4) RETURNING id",
    [userId, cleanTitle, now, now],
  );
  const created = await getChatThread(userId, Number(rows[0].id));
  if (!created) throw new Error("Impossible de créer la discussion");
  return created;
}

export async function renameChatThread(
  userId: string,
  id: number,
  title: string,
): Promise<ChatThread | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const cleanTitle = title.trim().slice(0, 90) || DEFAULT_THREAD_TITLE;
  const rows = await query(
    "UPDATE chat_threads SET title = $3, updated_at = $4 WHERE user_id = $1 AND id = $2 RETURNING id",
    [userId, id, cleanTitle, nowIso()],
  );
  if (rows.length === 0) return null;
  return getChatThread(userId, id);
}

/** Donne un titre à une discussion encore vierge (à partir du premier message). */
export async function autoTitleChatThread(
  userId: string,
  id: number,
  title: string,
): Promise<ChatThread | null> {
  const thread = await getChatThread(userId, id);
  if (!thread) return null;
  if (thread.title !== DEFAULT_THREAD_TITLE) return thread;
  const cleanTitle = title.trim().slice(0, 90);
  if (!cleanTitle) return thread;
  await query(
    "UPDATE chat_threads SET title = $3, updated_at = $4 WHERE user_id = $1 AND id = $2",
    [userId, id, cleanTitle, nowIso()],
  );
  return getChatThread(userId, id);
}

export async function deleteChatThread(userId: string, id: number): Promise<boolean> {
  if (!Number.isInteger(id) || id <= 0) return false;
  const rows = await query(
    "DELETE FROM chat_threads WHERE user_id = $1 AND id = $2 RETURNING id",
    [userId, id],
  );
  return rows.length > 0;
}

type ChatMessageRow = {
  id: string | number;
  thread_id: string | number;
  role: string;
  content: string;
  created_at: Date | string;
};

function mapChatMessage(row: ChatMessageRow): ChatMessage {
  return {
    id: Number(row.id),
    threadId: Number(row.thread_id),
    role: row.role === "assistant" ? "assistant" : "user",
    content: row.content,
    createdAt: toIso(row.created_at),
  };
}

export async function listChatMessages(userId: string, threadId: number): Promise<ChatMessage[]> {
  const rows = await query<ChatMessageRow>(
    `SELECT m.* FROM chat_messages m
     JOIN chat_threads t ON t.id = m.thread_id AND t.user_id = $1
     WHERE m.thread_id = $2 AND m.user_id = $1
     ORDER BY m.id ASC`,
    [userId, threadId],
  );
  return rows.map(mapChatMessage);
}

export async function addChatMessage(
  userId: string,
  threadId: number,
  role: ChatMessage["role"],
  content: string,
): Promise<ChatMessage> {
  const now = nowIso();
  const rows = await query<ChatMessageRow>(
    "INSERT INTO chat_messages (user_id, thread_id, role, content, created_at) VALUES ($1, $2, $3, $4, $5) RETURNING *",
    [userId, threadId, role, content, now],
  );
  await query("UPDATE chat_threads SET updated_at = $3 WHERE user_id = $1 AND id = $2", [
    userId,
    threadId,
    now,
  ]);
  return mapChatMessage(rows[0]);
}

/* ------------------------------- Onboarding -------------------------------- */

const ONBOARDING_SETTING_KEY = "onboarding";

/**
 * Indique si l'utilisateur a terminé l'onboarding.
 * Les comptes existants qui ont déjà un profil rempli sont considérés comme
 * ayant terminé (le drapeau est enregistré au premier passage).
 */
export async function isOnboardingComplete(userId: string): Promise<boolean> {
  try {
    const rows = await query<SettingRow>(
      "SELECT value FROM app_settings WHERE user_id = $1 AND key = $2",
      [userId, ONBOARDING_SETTING_KEY],
    );
    if (rows[0]) {
      const parsed = parseJsonValue<unknown>(rows[0].value, null);
      if (
        parsed &&
        typeof parsed === "object" &&
        !Array.isArray(parsed) &&
        (parsed as Record<string, unknown>).completed === true
      ) {
        return true;
      }
    }
    const profile = await getProfile(userId);
    if (profile.companyName.trim().length > 0) {
      await completeOnboarding(userId);
      return true;
    }
    return false;
  } catch (error) {
    console.error("[onboarding] isOnboardingComplete", error);
    // En cas d'erreur passagère, ne pas bloquer l'accès à l'espace de travail.
    return true;
  }
}

export async function completeOnboarding(userId: string): Promise<void> {
  await query(
    `INSERT INTO app_settings (user_id, key, value, updated_at) VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
    [
      userId,
      ONBOARDING_SETTING_KEY,
      JSON.stringify({ completed: true, completedAt: nowIso() }),
      nowIso(),
    ],
  );
}

/* ------------------------------ Réglages IA ------------------------------- */

const AI_MODEL_SETTING_KEY = "ai_model";

type SettingRow = { value: unknown };

/** Choix de modèle enregistré depuis l'interface (null = aucun choix explicite). */
export async function getAiModelPreference(userId: string): Promise<AiModelPreference | null> {
  const rows = await query<SettingRow>(
    "SELECT value FROM app_settings WHERE user_id = $1 AND key = $2",
    [userId, AI_MODEL_SETTING_KEY],
  );
  if (!rows[0]) return null;
  const parsed = parseJsonValue<unknown>(rows[0].value, null);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  const record = parsed as Record<string, unknown>;
  const providerID = typeof record.providerID === "string" ? record.providerID.trim() : "";
  const id = typeof record.id === "string" ? record.id.trim() : "";
  const name = typeof record.name === "string" ? record.name.trim() : "";
  if (!providerID || !id) return null;
  return { providerID, id, name: name || id };
}

export async function setAiModelPreference(userId: string, preference: AiModelPreference): Promise<void> {
  await query(
    `INSERT INTO app_settings (user_id, key, value, updated_at) VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
    [userId, AI_MODEL_SETTING_KEY, JSON.stringify(preference), nowIso()],
  );
}

export async function clearAiModelPreference(userId: string): Promise<void> {
  await query("DELETE FROM app_settings WHERE user_id = $1 AND key = $2", [
    userId,
    AI_MODEL_SETTING_KEY,
  ]);
}
