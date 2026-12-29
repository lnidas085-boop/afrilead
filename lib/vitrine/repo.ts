import { nowIso, parseJsonValue, query, toIso } from "../db";
import { getProfile } from "../repo";
import type { Profile } from "../types";
import { ensureVitrineSchema } from "./schema";
import type {
  PublicChatSource,
  VitrineChatMessage,
  VitrineDocument,
  VitrineRequest,
  VitrineRequestStatus,
  VitrineService,
  VitrineSettings,
  VitrineStats,
} from "./types";

/* ---------------------------------- Slug ----------------------------------- */

export function slugify(value: string): string {
  const base = (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return base || "entreprise";
}

export function isValidSlug(value: string): boolean {
  return /^[a-z0-9](?:[a-z0-9-]{1,58}[a-z0-9])?$/.test(value);
}

async function uniqueSlug(baseInput: string, excludeUserId?: string): Promise<string> {
  const base = slugify(baseInput);
  for (let attempt = 1; attempt < 200; attempt += 1) {
    const candidate = attempt === 1 ? base : `${base}-${attempt}`;
    const rows = await query<{ user_id: string }>(
      "SELECT user_id FROM vitrine_settings WHERE slug = $1 LIMIT 1",
      [candidate],
    );
    if (rows.length === 0 || (excludeUserId && rows[0].user_id === excludeUserId)) {
      return candidate;
    }
  }
  return `${base}-${Date.now().toString(36)}`;
}

/* -------------------------------- Settings --------------------------------- */

type SettingsRow = {
  user_id: string;
  slug: string;
  published: boolean;
  company_name: string;
  activity: string;
  offer: string;
  value_props: string;
  headline: string;
  description: string;
  hours: string;
  zone: string;
  contact_email: string;
  contact_phone: string;
  whatsapp: string;
  chatbot_enabled: boolean;
  created_at: Date | string;
  updated_at: Date | string;
};

function mapSettings(row: SettingsRow): VitrineSettings {
  return {
    slug: row.slug,
    published: Boolean(row.published),
    companyName: row.company_name ?? "",
    activity: row.activity ?? "",
    offer: row.offer ?? "",
    valueProps: row.value_props ?? "",
    headline: row.headline ?? "",
    description: row.description ?? "",
    hours: row.hours ?? "",
    zone: row.zone ?? "",
    contactEmail: row.contact_email ?? "",
    contactPhone: row.contact_phone ?? "",
    whatsapp: row.whatsapp ?? "",
    chatbotEnabled: Boolean(row.chatbot_enabled),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function getVitrineSettings(userId: string): Promise<VitrineSettings> {
  await ensureVitrineSchema();
  const rows = await query<SettingsRow>(
    "SELECT * FROM vitrine_settings WHERE user_id = $1 LIMIT 1",
    [userId],
  );
  if (rows[0]) return mapSettings(rows[0]);

  const profile = await getProfile(userId);
  const slug = await uniqueSlug(profile.companyName || "entreprise", userId);
  const inserted = await query<SettingsRow>(
    `INSERT INTO vitrine_settings
       (user_id, slug, company_name, activity, offer, value_props, headline, description, zone,
        contact_email, contact_phone, whatsapp, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
     ON CONFLICT (user_id) DO NOTHING
     RETURNING *`,
    [
      userId,
      slug,
      profile.companyName,
      profile.activity,
      profile.offer,
      profile.valueProps,
      profile.activity || profile.companyName,
      profile.valueProps || profile.offer,
      profile.zone,
      profile.email,
      profile.phone,
      profile.phone,
      nowIso(),
    ],
  );
  if (inserted[0]) return mapSettings(inserted[0]);
  const retry = await query<SettingsRow>(
    "SELECT * FROM vitrine_settings WHERE user_id = $1 LIMIT 1",
    [userId],
  );
  return mapSettings(retry[0]);
}

export type VitrineSettingsInput = {
  slug: string;
  published: boolean;
  companyName: string;
  activity: string;
  offer: string;
  valueProps: string;
  headline: string;
  description: string;
  hours: string;
  zone: string;
  contactEmail: string;
  contactPhone: string;
  whatsapp: string;
  chatbotEnabled: boolean;
};

export async function saveVitrineSettings(
  userId: string,
  input: VitrineSettingsInput,
): Promise<VitrineSettings> {
  await ensureVitrineSchema();
  await getVitrineSettings(userId);
  const existing = await query<{ slug: string }>(
    "SELECT slug FROM vitrine_settings WHERE user_id = $1 LIMIT 1",
    [userId],
  );
  let slug = slugify(input.slug);
  if (!isValidSlug(slug)) slug = slugify(slug);
  if (!existing[0] || existing[0].slug !== slug) {
    slug = await uniqueSlug(slug, userId);
  }
  const rows = await query<SettingsRow>(
    `UPDATE vitrine_settings SET
       slug = $2, published = $3, company_name = $4, activity = $5, offer = $6, value_props = $7,
       headline = $8, description = $9, hours = $10, zone = $11,
       contact_email = $12, contact_phone = $13, whatsapp = $14, chatbot_enabled = $15, updated_at = $16
     WHERE user_id = $1
     RETURNING *`,
    [
      userId,
      slug,
      input.published,
      input.companyName,
      input.activity,
      input.offer,
      input.valueProps,
      input.headline,
      input.description,
      input.hours,
      input.zone,
      input.contactEmail,
      input.contactPhone,
      input.whatsapp,
      input.chatbotEnabled,
      nowIso(),
    ],
  );
  return mapSettings(rows[0]);
}

/* -------------------------------- Services --------------------------------- */

type ServiceRow = {
  id: string | number;
  name: string;
  description: string;
  price: string;
  duration: string;
  image_url: string;
  sort_order: number;
  created_at: Date | string;
  updated_at: Date | string;
};

function mapService(row: ServiceRow): VitrineService {
  return {
    id: Number(row.id),
    name: row.name,
    description: row.description ?? "",
    price: row.price ?? "",
    duration: row.duration ?? "",
    imageUrl: row.image_url ?? "",
    sortOrder: Number(row.sort_order ?? 0),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function listVitrineServices(userId: string): Promise<VitrineService[]> {
  await ensureVitrineSchema();
  const rows = await query<ServiceRow>(
    "SELECT * FROM vitrine_services WHERE user_id = $1 ORDER BY sort_order ASC, id ASC",
    [userId],
  );
  return rows.map(mapService);
}

export type ServiceInput = {
  name: string;
  description: string;
  price: string;
  duration: string;
  imageUrl: string;
  sortOrder: number;
};

export async function createVitrineService(
  userId: string,
  input: ServiceInput,
): Promise<VitrineService> {
  await ensureVitrineSchema();
  const rows = await query<ServiceRow>(
    `INSERT INTO vitrine_services (user_id, name, description, price, duration, image_url, sort_order, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $8)
     RETURNING *`,
    [
      userId,
      input.name,
      input.description,
      input.price,
      input.duration,
      input.imageUrl,
      input.sortOrder,
      nowIso(),
    ],
  );
  return mapService(rows[0]);
}

export async function updateVitrineService(
  userId: string,
  id: number,
  input: ServiceInput,
): Promise<VitrineService | null> {
  await ensureVitrineSchema();
  const rows = await query<ServiceRow>(
    `UPDATE vitrine_services SET
       name = $3, description = $4, price = $5, duration = $6, image_url = $7, sort_order = $8, updated_at = $9
     WHERE user_id = $1 AND id = $2
     RETURNING *`,
    [
      userId,
      id,
      input.name,
      input.description,
      input.price,
      input.duration,
      input.imageUrl,
      input.sortOrder,
      nowIso(),
    ],
  );
  return rows[0] ? mapService(rows[0]) : null;
}

export async function deleteVitrineService(userId: string, id: number): Promise<boolean> {
  await ensureVitrineSchema();
  const rows = await query<{ id: string }>(
    "DELETE FROM vitrine_services WHERE user_id = $1 AND id = $2 RETURNING id",
    [userId, id],
  );
  return rows.length > 0;
}

/* ------------------------------- Documents --------------------------------- */

type DocumentRow = {
  id: string | number;
  title: string;
  source_type: string;
  source_url: string;
  filename: string;
  status: string;
  char_count: number;
  chunk_count: number;
  error: string;
  created_at: Date | string;
  updated_at: Date | string;
};

function mapDocument(row: DocumentRow): VitrineDocument {
  return {
    id: Number(row.id),
    title: row.title,
    sourceType: (row.source_type as VitrineDocument["sourceType"]) ?? "txt",
    sourceUrl: row.source_url ?? "",
    filename: row.filename ?? "",
    status: row.status === "error" ? "error" : "ready",
    charCount: Number(row.char_count ?? 0),
    chunkCount: Number(row.chunk_count ?? 0),
    error: row.error ?? "",
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function listVitrineDocuments(userId: string): Promise<VitrineDocument[]> {
  await ensureVitrineSchema();
  const rows = await query<DocumentRow>(
    "SELECT * FROM vitrine_documents WHERE user_id = $1 ORDER BY id DESC",
    [userId],
  );
  return rows.map(mapDocument);
}

export async function createVitrineDocument(
  userId: string,
  input: {
    title: string;
    sourceType: VitrineDocument["sourceType"];
    sourceUrl: string;
    filename: string;
    text: string;
    chunks: string[];
    error?: string;
  },
): Promise<VitrineDocument> {
  await ensureVitrineSchema();
  const failed = Boolean(input.error);
  const rows = await query<DocumentRow>(
    `INSERT INTO vitrine_documents
       (user_id, title, source_type, source_url, filename, status, char_count, chunk_count, error, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $10)
     RETURNING *`,
    [
      userId,
      input.title,
      input.sourceType,
      input.sourceUrl,
      input.filename,
      failed ? "error" : "ready",
      input.text.length,
      input.chunks.length,
      input.error ?? "",
      nowIso(),
    ],
  );
  const doc = mapDocument(rows[0]);
  if (!failed && input.chunks.length > 0) {
    for (let index = 0; index < input.chunks.length; index += 1) {
      await query(
        `INSERT INTO vitrine_chunks (user_id, document_id, content, position, created_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [userId, doc.id, input.chunks[index], index, nowIso()],
      );
    }
  }
  return doc;
}

export async function getVitrineDocumentPreview(
  userId: string,
  id: number,
): Promise<{ document: VitrineDocument; chunks: { position: number; content: string }[] } | null> {
  await ensureVitrineSchema();
  const rows = await query<DocumentRow>(
    "SELECT * FROM vitrine_documents WHERE user_id = $1 AND id = $2 LIMIT 1",
    [userId, id],
  );
  if (!rows[0]) return null;
  const chunks = await query<{ position: number; content: string }>(
    `SELECT position, content FROM vitrine_chunks
      WHERE user_id = $1 AND document_id = $2
      ORDER BY position ASC, id ASC`,
    [userId, id],
  );
  return {
    document: mapDocument(rows[0]),
    chunks: chunks.map((chunk) => ({
      position: Number(chunk.position ?? 0),
      content: chunk.content,
    })),
  };
}

export async function deleteVitrineDocument(userId: string, id: number): Promise<boolean> {
  await ensureVitrineSchema();
  await query("DELETE FROM vitrine_chunks WHERE user_id = $1 AND document_id = $2", [userId, id]);
  const rows = await query<{ id: string }>(
    "DELETE FROM vitrine_documents WHERE user_id = $1 AND id = $2 RETURNING id",
    [userId, id],
  );
  return rows.length > 0;
}

export type RetrievalChunk = {
  documentId: number;
  title: string;
  content: string;
  position: number;
};

export async function listChunksForRetrieval(userId: string): Promise<RetrievalChunk[]> {
  await ensureVitrineSchema();
  const rows = await query<{
    document_id: string | number;
    title: string;
    content: string;
    position: number;
  }>(
    `SELECT c.document_id, d.title, c.content, c.position
       FROM vitrine_chunks c
       JOIN vitrine_documents d ON d.id = c.document_id AND d.user_id = c.user_id
      WHERE c.user_id = $1 AND d.status = 'ready'
      ORDER BY c.document_id DESC, c.position ASC
      LIMIT 800`,
    [userId],
  );
  return rows.map((row) => ({
    documentId: Number(row.document_id),
    title: row.title,
    content: row.content,
    position: Number(row.position),
  }));
}

/* ------------------------------- Demandes ---------------------------------- */

type RequestRow = {
  id: string | number;
  name: string;
  email: string;
  phone: string;
  message: string;
  status: string;
  created_at: Date | string;
  updated_at: Date | string;
};

function normalizeRequestStatus(value: string): VitrineRequestStatus {
  if (value === "en_cours" || value === "traite") return value;
  return "nouveau";
}

function mapRequest(row: RequestRow): VitrineRequest {
  return {
    id: Number(row.id),
    name: row.name ?? "",
    email: row.email ?? "",
    phone: row.phone ?? "",
    message: row.message ?? "",
    status: normalizeRequestStatus(row.status),
    createdAt: toIso(row.created_at),
    updatedAt: toIso(row.updated_at),
  };
}

export async function listVitrineRequests(userId: string): Promise<VitrineRequest[]> {
  await ensureVitrineSchema();
  const rows = await query<RequestRow>(
    "SELECT * FROM vitrine_requests WHERE user_id = $1 ORDER BY created_at DESC LIMIT 200",
    [userId],
  );
  return rows.map(mapRequest);
}

export async function createVitrineRequest(
  userId: string,
  input: { name: string; email: string; phone: string; message: string },
): Promise<VitrineRequest> {
  await ensureVitrineSchema();
  const rows = await query<RequestRow>(
    `INSERT INTO vitrine_requests (user_id, name, email, phone, message, status, created_at, updated_at)
     VALUES ($1, $2, $3, $4, $5, 'nouveau', $6, $6)
     RETURNING *`,
    [userId, input.name, input.email, input.phone, input.message, nowIso()],
  );
  return mapRequest(rows[0]);
}

export async function updateVitrineRequestStatus(
  userId: string,
  id: number,
  status: VitrineRequestStatus,
): Promise<VitrineRequest | null> {
  await ensureVitrineSchema();
  const rows = await query<RequestRow>(
    `UPDATE vitrine_requests SET status = $3, updated_at = $4
      WHERE user_id = $1 AND id = $2
      RETURNING *`,
    [userId, id, status, nowIso()],
  );
  return rows[0] ? mapRequest(rows[0]) : null;
}

/* --------------------------------- Événements ------------------------------- */

export async function recordVitrineEvent(
  userId: string,
  eventType: "view" | "whatsapp_click",
): Promise<void> {
  await ensureVitrineSchema();
  await query(
    `INSERT INTO vitrine_events (user_id, event_type, created_at) VALUES ($1, $2, $3)`,
    [userId, eventType, nowIso()],
  );
}

export async function getVitrineStats(userId: string): Promise<VitrineStats> {
  await ensureVitrineSchema();
  const [views, whatsapp, questions, unanswered, requests, newRequests] = await Promise.all([
    query<{ count: number | string }>(
      "SELECT count(*)::int AS count FROM vitrine_events WHERE user_id = $1 AND event_type = 'view'",
      [userId],
    ),
    query<{ count: number | string }>(
      "SELECT count(*)::int AS count FROM vitrine_events WHERE user_id = $1 AND event_type = 'whatsapp_click'",
      [userId],
    ),
    query<{ count: number | string }>(
      "SELECT count(*)::int AS count FROM vitrine_chat_messages WHERE user_id = $1 AND role = 'user'",
      [userId],
    ),
    query<{ count: number | string }>(
      "SELECT count(*)::int AS count FROM vitrine_chat_messages WHERE user_id = $1 AND role = 'assistant' AND answered = false",
      [userId],
    ),
    query<{ count: number | string }>(
      "SELECT count(*)::int AS count FROM vitrine_requests WHERE user_id = $1",
      [userId],
    ),
    query<{ count: number | string }>(
      "SELECT count(*)::int AS count FROM vitrine_requests WHERE user_id = $1 AND status = 'nouveau'",
      [userId],
    ),
  ]);
  return {
    views: Number(views[0]?.count ?? 0),
    whatsappClicks: Number(whatsapp[0]?.count ?? 0),
    questions: Number(questions[0]?.count ?? 0),
    unanswered: Number(unanswered[0]?.count ?? 0),
    requests: Number(requests[0]?.count ?? 0),
    newRequests: Number(newRequests[0]?.count ?? 0),
  };
}

/* ------------------------------- Chat public -------------------------------- */

export async function countSessionQuestionsSince(
  sessionId: string,
  sinceIso: string,
): Promise<number> {
  await ensureVitrineSchema();
  const rows = await query<{ count: number | string }>(
    `SELECT count(*)::int AS count FROM vitrine_chat_messages
      WHERE session_id = $1 AND role = 'user' AND created_at >= $2::timestamptz`,
    [sessionId, sinceIso],
  );
  return Number(rows[0]?.count ?? 0);
}

export async function insertVitrineChatMessage(input: {
  userId: string;
  sessionId: string;
  role: "user" | "assistant";
  content: string;
  sources?: PublicChatSource[];
  answered?: boolean;
}): Promise<void> {
  await ensureVitrineSchema();
  await query(
    `INSERT INTO vitrine_chat_messages (user_id, session_id, role, content, sources_json, answered, created_at)
     VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)`,
    [
      input.userId,
      input.sessionId,
      input.role,
      input.content,
      JSON.stringify(input.sources ?? []),
      input.answered ?? true,
      nowIso(),
    ],
  );
}

export async function listRecentVitrineChat(
  userId: string,
  limit = 40,
): Promise<VitrineChatMessage[]> {
  await ensureVitrineSchema();
  const rows = await query<{
    id: string | number;
    role: string;
    content: string;
    sources_json: unknown;
    created_at: Date | string;
  }>(
    `SELECT id, role, content, sources_json, created_at
       FROM vitrine_chat_messages
      WHERE user_id = $1
      ORDER BY created_at DESC
      LIMIT $2`,
    [userId, limit],
  );
  return rows.reverse().map((row) => ({
    id: Number(row.id),
    role: row.role === "user" ? "user" : "assistant",
    content: row.content,
    sources: parseJsonValue<PublicChatSource[]>(row.sources_json, []),
    createdAt: toIso(row.created_at),
  }));
}

/* ------------------------------ Vitrine publique ---------------------------- */

export type PublishedVitrine = {
  ownerId: string;
  settings: VitrineSettings;
  services: VitrineService[];
  profile: Profile;
};

/** Applique les informations propres à la vitrine par-dessus le profil entreprise. */
export function effectiveVitrineProfile(
  profile: Profile,
  settings: VitrineSettings,
): Profile {
  return {
    ...profile,
    companyName: settings.companyName || profile.companyName,
    activity: settings.activity || profile.activity,
    offer: settings.offer || profile.offer,
    valueProps: settings.valueProps || profile.valueProps,
    zone: settings.zone || profile.zone,
    email: settings.contactEmail || profile.email,
    phone: settings.contactPhone || profile.phone,
  };
}

export async function getPublishedVitrineBySlug(slug: string): Promise<PublishedVitrine | null> {
  await ensureVitrineSchema();
  if (!isValidSlug(slug)) return null;
  const rows = await query<SettingsRow & { user_id: string }>(
    "SELECT * FROM vitrine_settings WHERE slug = $1 AND published = true LIMIT 1",
    [slug],
  );
  if (!rows[0]) return null;
  const ownerId = rows[0].user_id;
  const [services, profile] = await Promise.all([
    listVitrineServices(ownerId),
    getProfile(ownerId),
  ]);
  return {
    ownerId,
    settings: mapSettings(rows[0]),
    services,
    profile,
  };
}

export async function countChunksForUser(userId: string): Promise<number> {
  await ensureVitrineSchema();
  const rows = await query<{ count: number | string }>(
    "SELECT count(*)::int AS count FROM vitrine_chunks WHERE user_id = $1",
    [userId],
  );
  return Number(rows[0]?.count ?? 0);
}
