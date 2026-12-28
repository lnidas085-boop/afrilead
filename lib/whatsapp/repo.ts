import { parseJsonValue, query, nowIso, toIso, toIsoOrNull } from "../db";
import type {
  WhatsAppAlert,
  WhatsAppAppointment,
  WhatsAppConversationStatus,
  WhatsAppConversationSummary,
  WhatsAppMessage,
  WhatsAppProvider,
  WhatsAppSessionState,
  WhatsAppSettings,
  WhatsAppTemperature,
} from "../types";
import { getWhatsAppAccessContext } from "./access";

/* --------------------------------- Réglages -------------------------------- */

export type SettingsRow = {
  user_id: string;
  provider: string;
  session_id: string;
  session_name: string;
  session_phone: string;
  session_state: string;
  session_error: string | null;
  session_checked_at: string | null;
  evolution_instance: string;
  evolution_name: string;
  evolution_phone: string;
  evolution_state: string;
  evolution_error: string | null;
  evolution_checked_at: string | null;
  owner_phone: string;
  enabled: boolean;
  custom_prompt: string;
  appointments_enabled: boolean;
  availability_days: string;
  availability_start_hour: number;
  availability_end_hour: number;
  timezone: string;
  daily_new_limit: number;
  daily_message_limit: number;
  followups_enabled: boolean;
  max_followups: number;
  followup_delay_hours: number;
  quiet_start_hour: number;
  quiet_end_hour: number;
  updated_at: string;
};

type RawSettingsRow = Omit<
  SettingsRow,
  "session_checked_at" | "evolution_checked_at" | "updated_at"
> & {
  session_checked_at: Date | string | null;
  evolution_checked_at: Date | string | null;
  updated_at: Date | string;
};

function mapSettingsRow(row: RawSettingsRow): SettingsRow {
  return {
    ...row,
    enabled: Boolean(row.enabled),
    appointments_enabled: Boolean(row.appointments_enabled),
    followups_enabled: Boolean(row.followups_enabled),
    session_checked_at: toIsoOrNull(row.session_checked_at),
    evolution_checked_at: toIsoOrNull(row.evolution_checked_at),
    updated_at: toIso(row.updated_at),
  };
}

function parseDays(raw: string): number[] {
  const days = raw
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((day) => Number.isInteger(day) && day >= 1 && day <= 7);
  const unique = Array.from(new Set(days)).sort((a, b) => a - b);
  return unique.length > 0 ? unique : [1, 2, 3, 4, 5];
}

/** Construit les réglages exposés pour le fournisseur actif (sessions séparées). */
export function settingsFromRow(
  row: SettingsRow,
  provider: WhatsAppProvider,
  isAdmin: boolean,
): WhatsAppSettings {
  const isEvolution = provider === "evolution";
  return {
    provider,
    isAdmin,
    enabled: Boolean(row.enabled),
    sessionId: isEvolution ? row.evolution_instance : row.session_id,
    sessionName: isEvolution ? row.evolution_name : row.session_name,
    sessionPhone: isEvolution ? row.evolution_phone : row.session_phone,
    ownerPhone: row.owner_phone,
    customPrompt: row.custom_prompt,
    appointmentsEnabled: Boolean(row.appointments_enabled),
    availabilityDays: parseDays(row.availability_days),
    availabilityStartHour: Number(row.availability_start_hour),
    availabilityEndHour: Number(row.availability_end_hour),
    timezone: row.timezone || "Europe/Paris",
    dailyNewLimit: Number(row.daily_new_limit),
    dailyMessageLimit: Number(row.daily_message_limit),
    followupsEnabled: Boolean(row.followups_enabled),
    maxFollowups: Number(row.max_followups),
    followupDelayHours: Number(row.followup_delay_hours),
    quietStartHour: Number(row.quiet_start_hour),
    quietEndHour: Number(row.quiet_end_hour),
    updatedAt: row.updated_at,
  };
}

export async function getWhatsAppSettingsRow(userId: string): Promise<SettingsRow> {
  const rows = await query<RawSettingsRow>(
    `WITH ins AS (
       INSERT INTO whatsapp_settings (user_id, updated_at) VALUES ($1, $2)
       ON CONFLICT (user_id) DO NOTHING
       RETURNING *
     )
     SELECT * FROM ins
     UNION ALL
     SELECT * FROM whatsapp_settings WHERE user_id = $1
     LIMIT 1`,
    [userId, nowIso()],
  );
  return mapSettingsRow(rows[0]);
}

export async function getWhatsAppSettingsRowByEvolutionInstance(
  instance: string,
): Promise<SettingsRow | null> {
  const rows = await query<RawSettingsRow>(
    "SELECT * FROM whatsapp_settings WHERE evolution_instance = $1 LIMIT 1",
    [instance],
  );
  return rows[0] ? mapSettingsRow(rows[0]) : null;
}

export async function getWhatsAppSettings(userId: string): Promise<WhatsAppSettings> {
  const row = await getWhatsAppSettingsRow(userId);
  const access = await getWhatsAppAccessContext(userId, row.provider);
  return settingsFromRow(row, access.provider, access.isAdmin);
}

/** Réglages complets + contexte d'accès (fournisseur résolu) en une seule lecture. */
export async function getWhatsAppSettingsContext(userId: string): Promise<{
  row: SettingsRow;
  provider: WhatsAppProvider;
  isAdmin: boolean;
  availableProviders: WhatsAppProvider[];
  settings: WhatsAppSettings;
}> {
  const row = await getWhatsAppSettingsRow(userId);
  const access = await getWhatsAppAccessContext(userId, row.provider);
  return {
    row,
    provider: access.provider,
    isAdmin: access.isAdmin,
    availableProviders: access.availableProviders,
    settings: settingsFromRow(row, access.provider, access.isAdmin),
  };
}

export async function setWhatsAppProvider(
  userId: string,
  provider: WhatsAppProvider,
): Promise<void> {
  await getWhatsAppSettingsRow(userId);
  await query(
    "UPDATE whatsapp_settings SET provider = $2, updated_at = $3 WHERE user_id = $1",
    [userId, provider, nowIso()],
  );
}

export type WhatsAppSettingsUpdate = Pick<
  WhatsAppSettings,
  | "ownerPhone"
  | "customPrompt"
  | "appointmentsEnabled"
  | "availabilityDays"
  | "availabilityStartHour"
  | "availabilityEndHour"
  | "timezone"
  | "dailyNewLimit"
  | "dailyMessageLimit"
  | "followupsEnabled"
  | "maxFollowups"
  | "followupDelayHours"
  | "quietStartHour"
  | "quietEndHour"
> & { enabled: boolean };

export async function saveWhatsAppSettings(
  userId: string,
  input: WhatsAppSettingsUpdate,
): Promise<WhatsAppSettings> {
  await query(
    `INSERT INTO whatsapp_settings (
       user_id, owner_phone, enabled, custom_prompt, appointments_enabled,
       availability_days, availability_start_hour, availability_end_hour,
       timezone, daily_new_limit, daily_message_limit,
       followups_enabled, max_followups, followup_delay_hours,
       quiet_start_hour, quiet_end_hour, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
     ON CONFLICT (user_id) DO UPDATE SET
       owner_phone = EXCLUDED.owner_phone,
       enabled = EXCLUDED.enabled,
       custom_prompt = EXCLUDED.custom_prompt,
       appointments_enabled = EXCLUDED.appointments_enabled,
       availability_days = EXCLUDED.availability_days,
       availability_start_hour = EXCLUDED.availability_start_hour,
       availability_end_hour = EXCLUDED.availability_end_hour,
       timezone = EXCLUDED.timezone,
       daily_new_limit = EXCLUDED.daily_new_limit,
       daily_message_limit = EXCLUDED.daily_message_limit,
       followups_enabled = EXCLUDED.followups_enabled,
       max_followups = EXCLUDED.max_followups,
       followup_delay_hours = EXCLUDED.followup_delay_hours,
       quiet_start_hour = EXCLUDED.quiet_start_hour,
       quiet_end_hour = EXCLUDED.quiet_end_hour,
       updated_at = EXCLUDED.updated_at`,
    [
      userId,
      input.ownerPhone,
      input.enabled,
      input.customPrompt,
      input.appointmentsEnabled,
      input.availabilityDays.join(","),
      input.availabilityStartHour,
      input.availabilityEndHour,
      input.timezone,
      input.dailyNewLimit,
      input.dailyMessageLimit,
      input.followupsEnabled,
      input.maxFollowups,
      input.followupDelayHours,
      input.quietStartHour,
      input.quietEndHour,
      nowIso(),
    ],
  );
  return getWhatsAppSettings(userId);
}

const SESSION_COLUMNS: Record<
  WhatsAppProvider,
  {
    id: string;
    name: string;
    phone: string;
    state: string;
    error: string;
    checkedAt: string;
  }
> = {
  waaconnect: {
    id: "session_id",
    name: "session_name",
    phone: "session_phone",
    state: "session_state",
    error: "session_error",
    checkedAt: "session_checked_at",
  },
  evolution: {
    id: "evolution_instance",
    name: "evolution_name",
    phone: "evolution_phone",
    state: "evolution_state",
    error: "evolution_error",
    checkedAt: "evolution_checked_at",
  },
};

export async function setWhatsAppSession(
  userId: string,
  provider: WhatsAppProvider,
  input: {
    id: string;
    name: string;
    phone?: string;
    state?: WhatsAppSessionState;
    error?: string | null;
  },
): Promise<void> {
  await getWhatsAppSettingsRow(userId);
  const columns = SESSION_COLUMNS[provider];
  const now = nowIso();
  await query(
    `UPDATE whatsapp_settings SET
       ${columns.id} = $2, ${columns.name} = $3, ${columns.phone} = COALESCE($4, ${columns.phone}),
       ${columns.state} = COALESCE($5, ${columns.state}), ${columns.error} = $6,
       ${columns.checkedAt} = $7, updated_at = $8
     WHERE user_id = $1`,
    [userId, input.id, input.name, input.phone ?? null, input.state ?? null, input.error ?? null, now, now],
  );
}

/** Détache la session du fournisseur indiqué (sans toucher aux réglages ni à l'autre fournisseur). */
export async function clearWhatsAppSession(
  userId: string,
  provider: WhatsAppProvider,
): Promise<void> {
  await getWhatsAppSettingsRow(userId);
  const columns = SESSION_COLUMNS[provider];
  await query(
    `UPDATE whatsapp_settings SET
       ${columns.id} = '', ${columns.name} = '', ${columns.phone} = '',
       ${columns.state} = 'UNKNOWN', ${columns.error} = NULL, ${columns.checkedAt} = NULL, updated_at = $2
     WHERE user_id = $1`,
    [userId, nowIso()],
  );
}

export async function updateWhatsAppSessionState(
  userId: string,
  provider: WhatsAppProvider,
  input: {
    state: WhatsAppSessionState;
    phone?: string;
    name?: string;
    error?: string | null;
  },
): Promise<void> {
  await getWhatsAppSettingsRow(userId);
  const columns = SESSION_COLUMNS[provider];
  const now = nowIso();
  if (input.phone !== undefined || input.name !== undefined) {
    await query(
      `UPDATE whatsapp_settings SET ${columns.state} = $2,
         ${columns.phone} = COALESCE($3, ${columns.phone}),
         ${columns.name} = COALESCE($4, ${columns.name}),
         ${columns.error} = $5, ${columns.checkedAt} = $6, updated_at = $7
       WHERE user_id = $1`,
      [userId, input.state, input.phone ?? null, input.name ?? null, input.error ?? null, now, now],
    );
  } else {
    await query(
      `UPDATE whatsapp_settings SET ${columns.state} = $2, ${columns.error} = $3,
         ${columns.checkedAt} = $4, updated_at = $5
       WHERE user_id = $1`,
      [userId, input.state, input.error ?? null, now, now],
    );
  }
}

/** Identifiants des utilisateurs dont l'agent WhatsApp est activé avec au moins une session. */
export async function listWhatsAppWorkerUserIds(): Promise<string[]> {
  const rows = await query<{ user_id: string }>(
    `SELECT user_id FROM whatsapp_settings
      WHERE enabled = true AND (session_id <> '' OR evolution_instance <> '')
      ORDER BY user_id`,
  );
  return rows.map((row) => row.user_id);
}

/* Heuristique de battement de cœur du worker (compte technique « __system__ »). */

const HEARTBEAT_KEY = "whatsapp_worker_heartbeat";
const SYSTEM_USER_ID = "__system__";

export async function touchWhatsAppHeartbeat(): Promise<void> {
  const now = nowIso();
  await query(
    `INSERT INTO app_users (id, email, name) VALUES ($1, NULL, 'Système')
     ON CONFLICT (id) DO NOTHING`,
    [SYSTEM_USER_ID],
  );
  await query(
    `INSERT INTO app_settings (user_id, key, value, updated_at) VALUES ($1, $2, $3::jsonb, $4)
     ON CONFLICT (user_id, key) DO UPDATE SET value = EXCLUDED.value, updated_at = EXCLUDED.updated_at`,
    [SYSTEM_USER_ID, HEARTBEAT_KEY, JSON.stringify(now), now],
  );
}

export async function getWhatsAppHeartbeat(): Promise<string | null> {
  const rows = await query<{ value: unknown }>(
    "SELECT value FROM app_settings WHERE user_id = $1 AND key = $2",
    [SYSTEM_USER_ID, HEARTBEAT_KEY],
  );
  if (!rows[0]) return null;
  const value = parseJsonValue<unknown>(rows[0].value, null);
  return typeof value === "string" ? value : null;
}

/* ------------------------------- Conversations ----------------------------- */

export type ConversationRow = {
  id: number;
  prospect_id: number | null;
  remote_jid: string;
  phone: string;
  name: string;
  status: string;
  temperature: string;
  summary: string;
  status_reason: string | null;
  ai_enabled: boolean;
  followups_sent: number;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  last_hot_notified_at: string | null;
  created_at: string;
  updated_at: string;
};

type RawConversationRow = {
  id: string | number;
  prospect_id: string | number | null;
  remote_jid: string;
  phone: string;
  name: string;
  status: string;
  temperature: string;
  summary: string;
  status_reason: string | null;
  ai_enabled: boolean;
  followups_sent: string | number;
  last_inbound_at: Date | string | null;
  last_outbound_at: Date | string | null;
  last_hot_notified_at: Date | string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

function mapConversationRow(row: RawConversationRow): ConversationRow {
  return {
    id: Number(row.id),
    prospect_id: row.prospect_id === null || row.prospect_id === undefined ? null : Number(row.prospect_id),
    remote_jid: row.remote_jid,
    phone: row.phone,
    name: row.name,
    status: row.status,
    temperature: row.temperature,
    summary: row.summary,
    status_reason: row.status_reason,
    ai_enabled: Boolean(row.ai_enabled),
    followups_sent: Number(row.followups_sent),
    last_inbound_at: toIsoOrNull(row.last_inbound_at),
    last_outbound_at: toIsoOrNull(row.last_outbound_at),
    last_hot_notified_at: toIsoOrNull(row.last_hot_notified_at),
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

const STATUS_VALUES: readonly WhatsAppConversationStatus[] = [
  "active",
  "paused",
  "needs_human",
  "opted_out",
  "closed",
];

const TEMPERATURE_VALUES: readonly WhatsAppTemperature[] = ["cold", "warm", "hot"];

function asStatus(value: string): WhatsAppConversationStatus {
  return (STATUS_VALUES as readonly string[]).includes(value)
    ? (value as WhatsAppConversationStatus)
    : "paused";
}

function asTemperature(value: string): WhatsAppTemperature {
  return (TEMPERATURE_VALUES as readonly string[]).includes(value)
    ? (value as WhatsAppTemperature)
    : "cold";
}

export async function getConversationRow(userId: string, id: number): Promise<ConversationRow | null> {
  if (!Number.isInteger(id) || id <= 0) return null;
  const rows = await query<RawConversationRow>(
    "SELECT * FROM whatsapp_conversations WHERE user_id = $1 AND id = $2",
    [userId, id],
  );
  return rows[0] ? mapConversationRow(rows[0]) : null;
}

export async function getConversationRowByPhone(
  userId: string,
  phone: string,
): Promise<ConversationRow | null> {
  const rows = await query<RawConversationRow>(
    "SELECT * FROM whatsapp_conversations WHERE user_id = $1 AND phone = $2 LIMIT 1",
    [userId, phone],
  );
  return rows[0] ? mapConversationRow(rows[0]) : null;
}

export async function getConversationRowByProspect(
  userId: string,
  prospectId: number,
): Promise<ConversationRow | null> {
  const rows = await query<RawConversationRow>(
    "SELECT * FROM whatsapp_conversations WHERE user_id = $1 AND prospect_id = $2 ORDER BY id DESC LIMIT 1",
    [userId, prospectId],
  );
  return rows[0] ? mapConversationRow(rows[0]) : null;
}

export async function getConversationRowByJid(
  userId: string,
  remoteJid: string,
): Promise<ConversationRow | null> {
  const rows = await query<RawConversationRow>(
    "SELECT * FROM whatsapp_conversations WHERE user_id = $1 AND remote_jid = $2 ORDER BY id DESC LIMIT 1",
    [userId, remoteJid],
  );
  return rows[0] ? mapConversationRow(rows[0]) : null;
}

export async function createConversation(
  userId: string,
  input: {
    prospectId: number | null;
    remoteJid: string;
    phone: string;
    name: string;
  },
): Promise<ConversationRow> {
  const now = nowIso();
  const rows = await query<RawConversationRow>(
    `INSERT INTO whatsapp_conversations
     (user_id, prospect_id, remote_jid, phone, name, status, temperature, ai_enabled, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'active', 'cold', true, $6, $7)
     RETURNING *`,
    [userId, input.prospectId, input.remoteJid, input.phone, input.name, now, now],
  );
  if (!rows[0]) throw new Error("Impossible de créer la conversation WhatsApp");
  return mapConversationRow(rows[0]);
}

/** Insère une conversation inconnue déjà marquée « intervention requise ». */
export async function createUnknownConversation(
  userId: string,
  input: { remoteJid: string; phone: string; name: string; now: string },
): Promise<ConversationRow> {
  const rows = await query<RawConversationRow>(
    `INSERT INTO whatsapp_conversations
     (user_id, prospect_id, remote_jid, phone, name, status, temperature, ai_enabled, summary, status_reason, created_at, updated_at)
     VALUES ($1, NULL, $2, $3, $4, 'needs_human', 'cold', false, '', 'Message entrant d''un contact inconnu — traiter manuellement.', $5, $6)
     RETURNING *`,
    [userId, input.remoteJid, input.phone, input.name, input.now, input.now],
  );
  if (!rows[0]) throw new Error("Conversation inconnue non créée");
  return mapConversationRow(rows[0]);
}

export type ConversationPatch = {
  remoteJid?: string;
  name?: string;
  status?: WhatsAppConversationStatus;
  temperature?: WhatsAppTemperature;
  summary?: string;
  statusReason?: string | null;
  aiEnabled?: boolean;
  followupsSent?: number;
  lastInboundAt?: string | null;
  lastOutboundAt?: string | null;
  lastHotNotifiedAt?: string | null;
};

export async function updateConversation(
  userId: string,
  id: number,
  patch: ConversationPatch,
): Promise<void> {
  const sets: string[] = [];
  const values: Array<string | number | boolean | null> = [];
  const add = (column: string, value: string | number | boolean | null) => {
    values.push(value);
    sets.push(`${column} = $${values.length + 3}`);
  };
  if (patch.remoteJid !== undefined) add("remote_jid", patch.remoteJid);
  if (patch.name !== undefined) add("name", patch.name);
  if (patch.status !== undefined) add("status", patch.status);
  if (patch.temperature !== undefined) add("temperature", patch.temperature);
  if (patch.summary !== undefined) add("summary", patch.summary);
  if (patch.statusReason !== undefined) add("status_reason", patch.statusReason);
  if (patch.aiEnabled !== undefined) add("ai_enabled", patch.aiEnabled);
  if (patch.followupsSent !== undefined) add("followups_sent", patch.followupsSent);
  if (patch.lastInboundAt !== undefined) add("last_inbound_at", patch.lastInboundAt);
  if (patch.lastOutboundAt !== undefined) add("last_outbound_at", patch.lastOutboundAt);
  if (patch.lastHotNotifiedAt !== undefined) add("last_hot_notified_at", patch.lastHotNotifiedAt);
  if (sets.length === 0) return;
  sets.push(`updated_at = $${values.length + 3}`);
  values.push(nowIso());
  await query(
    `UPDATE whatsapp_conversations SET ${sets.join(", ")} WHERE user_id = $1 AND id = $2`,
    [userId, id, ...values],
  );
}

type RawConversationSummaryRow = RawConversationRow & {
  last_message: string | null;
  last_message_at: Date | string | null;
  scheduled_at: Date | string | null;
  scheduled_kind: string | null;
  has_appointment: boolean;
};

function mapSummary(row: RawConversationSummaryRow): WhatsAppConversationSummary {
  const status = asStatus(row.status);
  const kind =
    row.scheduled_kind === "initial" || row.scheduled_kind === "reply" || row.scheduled_kind === "followup"
      ? row.scheduled_kind
      : null;
  return {
    id: Number(row.id),
    prospectId: row.prospect_id === null ? null : Number(row.prospect_id),
    phone: row.phone,
    name: row.name,
    status,
    statusReason: row.status_reason,
    temperature: asTemperature(row.temperature),
    summary: row.summary,
    aiEnabled: Boolean(row.ai_enabled),
    followupsSent: Number(row.followups_sent),
    lastInboundAt: toIsoOrNull(row.last_inbound_at),
    lastOutboundAt: toIsoOrNull(row.last_outbound_at),
    lastMessage: row.last_message,
    lastMessageAt: toIsoOrNull(row.last_message_at),
    scheduledAt: toIsoOrNull(row.scheduled_at),
    scheduledKind: kind,
    hasAppointment: Boolean(row.has_appointment),
    needsAttention: status === "needs_human",
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

const SUMMARY_SELECT = `
  SELECT c.*,
    (SELECT m.content FROM whatsapp_messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message,
    (SELECT m.created_at FROM whatsapp_messages m WHERE m.conversation_id = c.id ORDER BY m.id DESC LIMIT 1) AS last_message_at,
    (SELECT j.due_at FROM whatsapp_jobs j
       WHERE j.user_id = c.user_id AND j.conversation_id = c.id
         AND j.status IN ('pending', 'running')
         AND j.type IN ('initial', 'reply', 'followup')
       ORDER BY j.due_at ASC, j.id ASC LIMIT 1) AS scheduled_at,
    (SELECT j.type FROM whatsapp_jobs j
       WHERE j.user_id = c.user_id AND j.conversation_id = c.id
         AND j.status IN ('pending', 'running')
         AND j.type IN ('initial', 'reply', 'followup')
       ORDER BY j.due_at ASC, j.id ASC LIMIT 1) AS scheduled_kind,
    EXISTS(SELECT 1 FROM whatsapp_appointments a WHERE a.conversation_id = c.id AND a.status = 'confirmed') AS has_appointment
  FROM whatsapp_conversations c
`;

export async function listConversations(
  userId: string,
  limit = 100,
): Promise<WhatsAppConversationSummary[]> {
  const rows = await query<RawConversationSummaryRow>(
    `${SUMMARY_SELECT} WHERE c.user_id = $1 ORDER BY c.updated_at DESC, c.id DESC LIMIT $2`,
    [userId, limit],
  );
  return rows.map(mapSummary);
}

export async function getConversationSummary(
  userId: string,
  id: number,
): Promise<WhatsAppConversationSummary | null> {
  const rows = await query<RawConversationSummaryRow>(
    `${SUMMARY_SELECT} WHERE c.user_id = $1 AND c.id = $2`,
    [userId, id],
  );
  return rows[0] ? mapSummary(rows[0]) : null;
}

/* --------------------------------- Messages -------------------------------- */

export type MessageRow = {
  id: number;
  conversation_id: number;
  direction: string;
  sender: string;
  content: string;
  wa_message_id: string | null;
  status: string;
  error: string | null;
  event_key: string | null;
  meta_json: string;
  created_at: string;
};

type RawMessageRow = {
  id: string | number;
  conversation_id: string | number;
  direction: string;
  sender: string;
  content: string;
  wa_message_id: string | null;
  status: string;
  error: string | null;
  event_key: string | null;
  meta_json: unknown;
  created_at: Date | string;
};

function mapMessageRow(row: RawMessageRow): MessageRow {
  return {
    id: Number(row.id),
    conversation_id: Number(row.conversation_id),
    direction: row.direction,
    sender: row.sender,
    content: row.content,
    wa_message_id: row.wa_message_id,
    status: row.status,
    error: row.error,
    event_key: row.event_key,
    meta_json: JSON.stringify(parseJsonValue<Record<string, unknown>>(row.meta_json, {})),
    created_at: toIso(row.created_at),
  };
}

export function mapMessage(row: MessageRow): WhatsAppMessage {
  const direction = row.direction === "out" ? "out" : "in";
  const sender =
    row.sender === "agent" || row.sender === "owner" || row.sender === "system" ? row.sender : "prospect";
  return {
    id: Number(row.id),
    conversationId: Number(row.conversation_id),
    direction,
    sender,
    content: row.content,
    status: row.status,
    error: row.error,
    createdAt: row.created_at,
  };
}

export async function listMessages(
  userId: string,
  conversationId: number,
  limit = 200,
): Promise<WhatsAppMessage[]> {
  const rows = await query<RawMessageRow>(
    `SELECT * FROM (
       SELECT * FROM whatsapp_messages
       WHERE user_id = $1 AND conversation_id = $2
       ORDER BY id DESC LIMIT $3
     ) sub ORDER BY id ASC`,
    [userId, conversationId, limit],
  );
  return rows.map((row) => mapMessage(mapMessageRow(row)));
}

export async function listAllMessages(
  userId: string,
  conversationId: number,
): Promise<MessageRow[]> {
  const rows = await query<RawMessageRow>(
    "SELECT * FROM whatsapp_messages WHERE user_id = $1 AND conversation_id = $2 ORDER BY id ASC",
    [userId, conversationId],
  );
  return rows.map(mapMessageRow);
}

export async function insertInboundMessage(
  userId: string,
  input: {
    conversationId: number;
    content: string;
    eventKey: string;
    meta?: Record<string, unknown>;
  },
): Promise<boolean> {
  const rows = await query(
    `INSERT INTO whatsapp_messages
     (user_id, conversation_id, direction, sender, content, status, event_key, meta_json, created_at)
     VALUES ($1, $2, 'in', 'prospect', $3, 'received', $4, $5::jsonb, $6)
     ON CONFLICT (event_key) DO NOTHING
     RETURNING id`,
    [
      userId,
      input.conversationId,
      input.content,
      input.eventKey,
      JSON.stringify(input.meta ?? {}),
      nowIso(),
    ],
  );
  return rows.length > 0;
}

export async function insertOutboundMessage(
  userId: string,
  input: {
    conversationId: number;
    sender: "agent" | "owner";
    content: string;
    status?: string;
    kind?: string;
  },
): Promise<number> {
  const rows = await query<{ id: string | number }>(
    `INSERT INTO whatsapp_messages
     (user_id, conversation_id, direction, sender, content, status, meta_json, created_at)
     VALUES ($1, $2, 'out', $3, $4, $5, $6::jsonb, $7)
     RETURNING id`,
    [
      userId,
      input.conversationId,
      input.sender,
      input.content,
      input.status ?? "sending",
      JSON.stringify({ kind: input.kind ?? "reply" }),
      nowIso(),
    ],
  );
  return Number(rows[0].id);
}

export async function updateOutboundMessage(
  userId: string,
  id: number,
  input: { status: string; waMessageId?: string | null; error?: string | null },
): Promise<void> {
  await query(
    "UPDATE whatsapp_messages SET status = $3, wa_message_id = $4, error = $5 WHERE user_id = $1 AND id = $2",
    [userId, id, input.status, input.waMessageId ?? null, input.error ?? null],
  );
}

export async function countOutboundByKind(
  userId: string,
  startIso: string,
  endIso: string,
  kinds: string[],
): Promise<number> {
  const rows = await query<{ meta_json: unknown }>(
    `SELECT meta_json FROM whatsapp_messages
     WHERE user_id = $1 AND direction = 'out' AND sender = 'agent' AND status IN ('sent', 'sending')
     AND created_at >= $2 AND created_at < $3`,
    [userId, startIso, endIso],
  );
  let count = 0;
  for (const row of rows) {
    const meta = parseJsonValue<{ kind?: unknown }>(row.meta_json, {});
    if (typeof meta.kind === "string" && kinds.includes(meta.kind)) count += 1;
  }
  return count;
}

/** Date du dernier message proactif de l'agent (initial ou relance) pour un utilisateur. */
export async function lastOutboundAtByKinds(
  userId: string,
  kinds: string[],
): Promise<string | null> {
  const rows = await query<{ meta_json: unknown; created_at: Date | string }>(
    `SELECT meta_json, created_at FROM whatsapp_messages
     WHERE user_id = $1 AND direction = 'out' AND sender = 'agent' AND status IN ('sent', 'sending')
     ORDER BY created_at DESC LIMIT 100`,
    [userId],
  );
  for (const row of rows) {
    const meta = parseJsonValue<{ kind?: unknown }>(row.meta_json, {});
    if (typeof meta.kind === "string" && kinds.includes(meta.kind)) return toIso(row.created_at);
  }
  return null;
}

/* ----------------------------------- Jobs ---------------------------------- */

export type JobType = "initial" | "reply" | "followup" | "owner_alert";

export type JobRow = {
  id: number;
  conversation_id: number | null;
  type: string;
  payload_json: string;
  due_at: string;
  status: string;
  attempts: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

type RawJobRow = {
  id: string | number;
  conversation_id: string | number | null;
  type: string;
  payload_json: unknown;
  due_at: Date | string;
  status: string;
  attempts: string | number;
  last_error: string | null;
  created_at: Date | string;
  updated_at: Date | string;
};

function mapJobRow(row: RawJobRow): JobRow {
  return {
    id: Number(row.id),
    conversation_id:
      row.conversation_id === null || row.conversation_id === undefined
        ? null
        : Number(row.conversation_id),
    type: row.type,
    payload_json: JSON.stringify(parseJsonValue<Record<string, unknown>>(row.payload_json, {})),
    due_at: toIso(row.due_at),
    status: row.status,
    attempts: Number(row.attempts ?? 0),
    last_error: row.last_error,
    created_at: toIso(row.created_at),
    updated_at: toIso(row.updated_at),
  };
}

export async function enqueueJob(
  userId: string,
  input: {
    conversationId: number | null;
    type: JobType;
    dueAt?: Date;
    payload?: Record<string, unknown>;
  },
): Promise<number> {
  const now = nowIso();
  const due = (input.dueAt ?? new Date()).toISOString();
  const rows = await query<{ id: string | number }>(
    `INSERT INTO whatsapp_jobs (user_id, conversation_id, type, payload_json, due_at, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4::jsonb, $5, 'pending', $6, $7)
     RETURNING id`,
    [userId, input.conversationId, input.type, JSON.stringify(input.payload ?? {}), due, now, now],
  );
  return Number(rows[0].id);
}

export async function hasPendingJob(
  userId: string,
  conversationId: number,
  type: JobType,
): Promise<boolean> {
  const rows = await query(
    "SELECT 1 AS present FROM whatsapp_jobs WHERE user_id = $1 AND conversation_id = $2 AND type = $3 AND status IN ('pending', 'running') LIMIT 1",
    [userId, conversationId, type],
  );
  return rows.length > 0;
}

/** Vrai si une tâche du type donné est en attente (hors tâche en cours d'exécution). */
export async function hasQueuedJob(
  userId: string,
  conversationId: number,
  type: JobType,
): Promise<boolean> {
  const rows = await query(
    "SELECT 1 AS present FROM whatsapp_jobs WHERE user_id = $1 AND conversation_id = $2 AND type = $3 AND status = 'pending' LIMIT 1",
    [userId, conversationId, type],
  );
  return rows.length > 0;
}

export async function cancelPendingJobs(
  userId: string,
  conversationId: number,
  types?: JobType[],
): Promise<void> {
  if (types && types.length > 0) {
    await query(
      `UPDATE whatsapp_jobs SET status = 'cancelled', updated_at = $3
       WHERE user_id = $1 AND conversation_id = $2 AND status = 'pending' AND type = ANY($4::text[])`,
      [userId, conversationId, nowIso(), types],
    );
  } else {
    await query(
      "UPDATE whatsapp_jobs SET status = 'cancelled', updated_at = $3 WHERE user_id = $1 AND conversation_id = $2 AND status = 'pending'",
      [userId, conversationId, nowIso()],
    );
  }
}

export async function cancelPendingJobsByType(userId: string, type: JobType): Promise<void> {
  await query(
    "UPDATE whatsapp_jobs SET status = 'cancelled', updated_at = $3 WHERE user_id = $1 AND type = $2 AND status = 'pending'",
    [userId, type, nowIso()],
  );
}

export async function claimNextDueJob(userId: string, now = new Date()): Promise<JobRow | null> {
  const iso = now.toISOString();
  const rows = await query<RawJobRow>(
    `WITH next AS (
       SELECT id FROM whatsapp_jobs
       WHERE user_id = $1 AND status = 'pending' AND due_at <= $2
       ORDER BY due_at ASC, id ASC
       LIMIT 1
       FOR UPDATE SKIP LOCKED
     )
     UPDATE whatsapp_jobs j SET status = 'running', updated_at = $3
     FROM next
     WHERE j.id = next.id AND j.status = 'pending'
     RETURNING j.*`,
    [userId, iso, nowIso()],
  );
  return rows[0] ? mapJobRow(rows[0]) : null;
}

export async function completeJob(userId: string, id: number): Promise<void> {
  await query("UPDATE whatsapp_jobs SET status = 'done', updated_at = $3 WHERE user_id = $1 AND id = $2", [
    userId,
    id,
    nowIso(),
  ]);
}

export async function failJob(userId: string, id: number, error: string): Promise<void> {
  await query(
    "UPDATE whatsapp_jobs SET status = 'failed', attempts = attempts + 1, last_error = $3, updated_at = $4 WHERE user_id = $1 AND id = $2",
    [userId, id, error, nowIso()],
  );
}

export async function rescheduleJob(userId: string, id: number, dueAt: Date): Promise<void> {
  await query(
    "UPDATE whatsapp_jobs SET status = 'pending', due_at = $3, updated_at = $4 WHERE user_id = $1 AND id = $2",
    [userId, id, dueAt.toISOString(), nowIso()],
  );
}

export async function listStaleRunningJobs(userId: string, olderThanIso: string): Promise<JobRow[]> {
  const rows = await query<RawJobRow>(
    "SELECT * FROM whatsapp_jobs WHERE user_id = $1 AND status = 'running' AND updated_at < $2",
    [userId, olderThanIso],
  );
  return rows.map(mapJobRow);
}

/* ------------------------------- Rendez-vous ------------------------------- */

type RawAppointmentRow = {
  id: string | number;
  conversation_id: string | number;
  prospect_id: string | number | null;
  starts_at: Date | string;
  ends_at: Date | string;
  status: string;
  notes: string;
  created_at: Date | string;
};

function mapAppointment(row: RawAppointmentRow): WhatsAppAppointment {
  return {
    id: Number(row.id),
    conversationId: Number(row.conversation_id),
    prospectId: row.prospect_id === null ? null : Number(row.prospect_id),
    startsAt: toIso(row.starts_at),
    endsAt: toIso(row.ends_at),
    status: row.status === "cancelled" ? "cancelled" : "confirmed",
    notes: row.notes,
    createdAt: toIso(row.created_at),
  };
}

export async function listBusyAppointments(
  userId: string,
): Promise<Array<{ startsAt: string; endsAt: string }>> {
  const rows = await query<{ starts_at: Date | string; ends_at: Date | string }>(
    "SELECT starts_at, ends_at FROM whatsapp_appointments WHERE user_id = $1 AND status = 'confirmed'",
    [userId],
  );
  return rows.map((row) => ({ startsAt: toIso(row.starts_at), endsAt: toIso(row.ends_at) }));
}

export async function listAppointmentsByConversation(
  userId: string,
  conversationId: number,
): Promise<WhatsAppAppointment[]> {
  const rows = await query<RawAppointmentRow>(
    "SELECT * FROM whatsapp_appointments WHERE user_id = $1 AND conversation_id = $2 ORDER BY starts_at DESC",
    [userId, conversationId],
  );
  return rows.map(mapAppointment);
}

export async function hasConfirmedAppointment(
  userId: string,
  conversationId: number,
): Promise<boolean> {
  const appointments = await listAppointmentsByConversation(userId, conversationId);
  return appointments.some((item) => item.status === "confirmed");
}

export async function insertAppointment(
  userId: string,
  input: {
    conversationId: number;
    prospectId: number | null;
    startsAt: string;
    endsAt: string;
    notes?: string;
  },
): Promise<WhatsAppAppointment> {
  const rows = await query<RawAppointmentRow>(
    `INSERT INTO whatsapp_appointments (user_id, conversation_id, prospect_id, starts_at, ends_at, status, notes, created_at)
     VALUES ($1, $2, $3, $4, $5, 'confirmed', $6, $7)
     RETURNING *`,
    [
      userId,
      input.conversationId,
      input.prospectId,
      input.startsAt,
      input.endsAt,
      input.notes ?? "",
      nowIso(),
    ],
  );
  return mapAppointment(rows[0]);
}

/* --------------------------------- Alertes --------------------------------- */

const globalForAlertSchema = globalThis as unknown as {
  __afrileadWhatsAppAlertColumns?: Promise<void>;
};

/**
 * Colonnes ajoutées après coup pour le suivi des canaux d'alerte (WhatsApp
 * optionnel + e-mail). Créées à la demande, sans migration manuelle.
 */
async function ensureAlertColumns(): Promise<void> {
  if (!globalForAlertSchema.__afrileadWhatsAppAlertColumns) {
    globalForAlertSchema.__afrileadWhatsAppAlertColumns = (async () => {
      await query("ALTER TABLE whatsapp_alerts ADD COLUMN IF NOT EXISTS email_status text NOT NULL DEFAULT 'pending'");
      await query("ALTER TABLE whatsapp_alerts ADD COLUMN IF NOT EXISTS email_error text");
      await query("ALTER TABLE whatsapp_alerts ADD COLUMN IF NOT EXISTS email_sent_at timestamptz");
    })().catch((error) => {
      globalForAlertSchema.__afrileadWhatsAppAlertColumns = undefined;
      throw error;
    });
  }
  await globalForAlertSchema.__afrileadWhatsAppAlertColumns;
}

type RawAlertRow = {
  id: string | number;
  conversation_id: string | number | null;
  prospect_id: string | number | null;
  reason: string;
  summary: string;
  status: string;
  error: string | null;
  job_id: string | number | null;
  acknowledged_at: Date | string | null;
  created_at: Date | string;
  sent_at: Date | string | null;
  email_status?: string | null;
  email_error?: string | null;
  email_sent_at?: Date | string | null;
};

function alertDeliveryStatus(
  raw: string | null | undefined,
): WhatsAppAlert["status"] {
  return raw === "sent" || raw === "failed" || raw === "skipped" ? raw : "pending";
}

function mapAlert(row: RawAlertRow): WhatsAppAlert {
  return {
    id: Number(row.id),
    conversationId: row.conversation_id === null ? null : Number(row.conversation_id),
    prospectId: row.prospect_id === null ? null : Number(row.prospect_id),
    reason: row.reason,
    summary: row.summary,
    status: alertDeliveryStatus(row.status),
    error: row.error,
    emailStatus: alertDeliveryStatus(row.email_status),
    emailError: row.email_error ?? null,
    acknowledgedAt: toIsoOrNull(row.acknowledged_at),
    createdAt: toIso(row.created_at),
    sentAt: toIsoOrNull(row.sent_at),
    emailSentAt: toIsoOrNull(row.email_sent_at ?? null),
  };
}

export async function createAlert(
  userId: string,
  input: {
    conversationId: number | null;
    prospectId: number | null;
    reason: string;
    summary: string;
  },
): Promise<WhatsAppAlert> {
  await ensureAlertColumns();
  const rows = await query<RawAlertRow>(
    `INSERT INTO whatsapp_alerts (user_id, conversation_id, prospect_id, reason, summary, status, email_status, created_at)
     VALUES ($1, $2, $3, $4, $5, 'pending', 'pending', $6)
     RETURNING *`,
    [userId, input.conversationId, input.prospectId, input.reason, input.summary, nowIso()],
  );
  return mapAlert(rows[0]);
}

export async function getAlert(userId: string, id: number): Promise<WhatsAppAlert | null> {
  await ensureAlertColumns();
  const rows = await query<RawAlertRow>(
    "SELECT * FROM whatsapp_alerts WHERE user_id = $1 AND id = $2",
    [userId, id],
  );
  return rows[0] ? mapAlert(rows[0]) : null;
}

export async function setAlertJob(userId: string, id: number, jobId: number): Promise<void> {
  await query("UPDATE whatsapp_alerts SET job_id = $3 WHERE user_id = $1 AND id = $2", [
    userId,
    id,
    jobId,
  ]);
}

export async function updateAlertStatus(
  userId: string,
  id: number,
  input: {
    status: WhatsAppAlert["status"];
    error?: string | null;
    sentAt?: string | null;
  },
): Promise<void> {
  await ensureAlertColumns();
  await query(
    "UPDATE whatsapp_alerts SET status = $3, error = $4, sent_at = $5 WHERE user_id = $1 AND id = $2",
    [userId, id, input.status, input.error ?? null, input.sentAt ?? null],
  );
}

export async function updateAlertEmailStatus(
  userId: string,
  id: number,
  input: {
    status: WhatsAppAlert["emailStatus"];
    error?: string | null;
    sentAt?: string | null;
  },
): Promise<void> {
  await ensureAlertColumns();
  await query(
    "UPDATE whatsapp_alerts SET email_status = $3, email_error = $4, email_sent_at = $5 WHERE user_id = $1 AND id = $2",
    [userId, id, input.status, input.error ?? null, input.sentAt ?? null],
  );
}

export async function listAlerts(userId: string, limit = 50): Promise<WhatsAppAlert[]> {
  await ensureAlertColumns();
  const rows = await query<RawAlertRow>(
    "SELECT * FROM whatsapp_alerts WHERE user_id = $1 ORDER BY created_at DESC, id DESC LIMIT $2",
    [userId, limit],
  );
  return rows.map(mapAlert);
}

export async function listAlertsByConversation(
  userId: string,
  conversationId: number,
): Promise<WhatsAppAlert[]> {
  await ensureAlertColumns();
  const rows = await query<RawAlertRow>(
    "SELECT * FROM whatsapp_alerts WHERE user_id = $1 AND conversation_id = $2 ORDER BY created_at DESC, id DESC",
    [userId, conversationId],
  );
  return rows.map(mapAlert);
}

export async function acknowledgeAlert(
  userId: string,
  id: number,
): Promise<WhatsAppAlert | null> {
  const rows = await query(
    "UPDATE whatsapp_alerts SET acknowledged_at = $3 WHERE user_id = $1 AND id = $2 RETURNING id",
    [userId, id, nowIso()],
  );
  if (rows.length === 0) return null;
  return getAlert(userId, id);
}

/* --------------------------- Compteurs et prospects ------------------------ */

export async function countConversationsCreated(
  userId: string,
  startIso: string,
  endIso: string,
): Promise<number> {
  const rows = await query<{ total: string | number }>(
    "SELECT COUNT(*) AS total FROM whatsapp_conversations WHERE user_id = $1 AND created_at >= $2 AND created_at < $3",
    [userId, startIso, endIso],
  );
  return Number(rows[0]?.total ?? 0);
}

export async function findRecentHotAlert(
  userId: string,
  conversationId: number,
  sinceIso: string,
): Promise<boolean> {
  const rows = await query(
    "SELECT 1 AS present FROM whatsapp_alerts WHERE user_id = $1 AND conversation_id = $2 AND created_at >= $3 AND reason LIKE 'Lead chaud%' LIMIT 1",
    [userId, conversationId, sinceIso],
  );
  return rows.length > 0;
}

export async function updateProspectStatusIfCurrent(
  userId: string,
  prospectId: number,
  allowedFrom: string[],
  newStatus: string,
): Promise<boolean> {
  if (allowedFrom.length === 0) return false;
  const rows = await query(
    `UPDATE prospects SET status = $3, updated_at = $4
     WHERE user_id = $1 AND id = $2 AND status = ANY($5::text[])
     RETURNING id`,
    [userId, prospectId, newStatus, nowIso(), allowedFrom],
  );
  return rows.length > 0;
}
