/**
 * Client serveur Evolution API v2 (WhatsApp Baileys).
 * L'URL, la clé API et le secret webhook restent côté serveur et ne sont jamais exposés.
 */
import { createHash } from "node:crypto";
import type { WhatsAppSessionState } from "../types";
import { WhatsAppError, type WaaIncomingMessage } from "./client";

const DEFAULT_TIMEOUT_MS = 30_000;
export const EVOLUTION_CONFIG_MESSAGE =
  "Evolution API n'est pas configuré : renseignez EVOLUTION_API_URL, EVOLUTION_API_KEY et EVOLUTION_WEBHOOK_SECRET côté serveur.";

export function getEvolutionApiUrl(): string {
  return (process.env.EVOLUTION_API_URL ?? "").trim().replace(/\/+$/, "");
}

export function getEvolutionApiKey(): string {
  return (process.env.EVOLUTION_API_KEY ?? "").trim();
}

export function getEvolutionWebhookSecret(): string {
  return (process.env.EVOLUTION_WEBHOOK_SECRET ?? "").trim();
}

export function isEvolutionConfigured(): boolean {
  return (
    getEvolutionApiUrl().length > 0 &&
    getEvolutionApiKey().length > 0 &&
    getEvolutionWebhookSecret().length > 0
  );
}

function appUrl(): string {
  return ((process.env.APP_URL ?? "").trim() || "https://afrilead-ten.vercel.app").replace(/\/+$/, "");
}

export function getEvolutionWebhookUrl(): string | null {
  const secret = getEvolutionWebhookSecret();
  if (!secret) return null;
  return `${appUrl()}/api/whatsapp/evolution/webhook?secret=${encodeURIComponent(secret)}`;
}

/** Nom opaque et stable dérivé de l'identifiant utilisateur (une instance par compte). */
export function evolutionInstanceNameForUser(userId: string): string {
  const hash = createHash("sha256").update(userId).digest("hex").slice(0, 24);
  return `afrilead-${hash}`;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function cleanDetail(value: string): string {
  return value.replace(/\s+/g, " ").trim().slice(0, 200);
}

function describeErrorValue(value: unknown): string {
  if (typeof value === "string") return value;
  if (value === null || value === undefined) return "";
  if (typeof value === "object") {
    const rec = value as Record<string, unknown>;
    if (rec.exists === false) return "numéro non inscrit sur WhatsApp";
    const nested = rec.message ?? rec.error ?? rec.text;
    if (typeof nested === "string") return nested;
    try {
      return JSON.stringify(value);
    } catch {
      return "";
    }
  }
  return String(value);
}

function errorDetail(raw: string): string {
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const response = asRecord(parsed.response);
    const responseMessage = response?.message;
    const parts = (value: unknown): string => {
      if (Array.isArray(value)) return value.map((item) => describeErrorValue(item)).filter(Boolean).join(" ; ");
      return describeErrorValue(value);
    };
    const fromResponse = parts(responseMessage);
    if (fromResponse) return cleanDetail(fromResponse);
    const fromMessage = parts(parsed.message);
    if (fromMessage) return cleanDetail(fromMessage);
    if (typeof parsed.error === "string") return cleanDetail(parsed.error);
  } catch {
    return cleanDetail(raw);
  }
  return "";
}

function httpMessage(status: number, detail: string): string {
  if (status === 401) {
    return "Clé API Evolution manquante ou invalide. Vérifiez EVOLUTION_API_KEY côté serveur.";
  }
  if (status === 403) {
    return `Evolution API a refusé la requête (accès ou instance non autorisée)${detail ? " : " + detail : "."}`;
  }
  if (status === 404) {
    return "Instance ou ressource Evolution API introuvable. Recréez la session si nécessaire.";
  }
  if (status === 409) {
    return `Une instance Evolution portant ce nom existe déjà${detail ? " : " + detail : "."}`;
  }
  if (status === 429) {
    return "Evolution API limite temporairement les requêtes. Nouvelle tentative dans quelques instants.";
  }
  if (status >= 500) {
    return "Evolution API rencontre une erreur temporaire. Réessayez dans quelques instants.";
  }
  return `Evolution API a refusé la requête (HTTP ${status})${detail ? " : " + detail : "."}`;
}

async function evoRequest<T>(
  path: string,
  options: { method?: string; body?: unknown; timeoutMs?: number } = {},
): Promise<T> {
  const url = getEvolutionApiUrl();
  const key = getEvolutionApiKey();
  if (!url || !key) {
    throw new WhatsAppError(EVOLUTION_CONFIG_MESSAGE);
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const headers: Record<string, string> = { apikey: key, Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${url}${path}`, {
      method: options.method ?? "GET",
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
    });
  } catch (error) {
    const name = (error as { name?: string })?.name;
    if (name === "TimeoutError" || name === "AbortError") {
      throw new WhatsAppError(
        `Evolution API n'a pas répondu à temps (${Math.round(timeoutMs / 1000)} secondes). Réessayez.`,
      );
    }
    throw new WhatsAppError("Impossible de joindre Evolution API. Vérifiez EVOLUTION_API_URL.");
  }

  let raw = "";
  try {
    raw = await response.text();
  } catch {
    raw = "";
  }

  if (!response.ok) {
    throw new WhatsAppError(httpMessage(response.status, errorDetail(raw)), response.status);
  }
  if (!raw) return {} as T;
  try {
    return JSON.parse(raw) as T;
  } catch {
    throw new WhatsAppError("La réponse d'Evolution API est illisible.");
  }
}

export function normalizeEvolutionState(raw: unknown): WhatsAppSessionState {
  const value = text(raw).trim().toLowerCase();
  if (["open", "connected", "online"].includes(value)) return "CONNECTED";
  if (["connecting", "pending", "created"].includes(value)) return "CONNECTING";
  if (["qrcode", "qr", "qr_ready", "qr ready"].includes(value)) return "QR_READY";
  if (["close", "closed", "disconnected", "disconnect"].includes(value)) return "DISCONNECTED";
  if (value === "paused") return "PAUSED";
  if (value === "error") return "ERROR";
  return "UNKNOWN";
}

function digitsFromJid(raw: string): string {
  const before = raw.split("@")[0] ?? "";
  return before.replace(/\D/g, "");
}

function normalizeQrImage(raw: string): string | null {
  const value = raw.trim();
  if (!value) return null;
  if (value.startsWith("data:image/")) return value;
  if (value.startsWith("http://") || value.startsWith("https://")) return value;
  if (value.length > 80 && /^[A-Za-z0-9+/=]+$/.test(value.slice(0, 120))) {
    return `data:image/png;base64,${value}`;
  }
  return null;
}

export type EvolutionSession = {
  id: string;
  name: string;
  status: WhatsAppSessionState;
  phone: string;
  lastError: string | null;
  lastSeen: string | null;
};

function phoneFromRecord(rec: Record<string, unknown>): string {
  const candidates = [
    text(rec.phone),
    text(rec.number),
    text(rec.owner),
    text(rec.ownerJid),
    text(rec.wuid),
  ];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const digits = candidate.includes("@") ? digitsFromJid(candidate) : candidate.replace(/\D/g, "");
    if (digits) return digits;
  }
  return "";
}

export async function createEvolutionInstance(instanceName: string): Promise<EvolutionSession & { qrCode: string | null }> {
  const payload = await evoRequest<unknown>("/instance/create", {
    method: "POST",
    body: { instanceName, qrcode: true, integration: "WHATSAPP-BAILEYS" },
    timeoutMs: 45_000,
  });
  const outer = asRecord(payload) ?? {};
  const nested = asRecord(outer.instance) ?? {};
  const qrRec = asRecord(outer.qrcode) ?? asRecord(outer.qr) ?? {};
  const qrCode =
    normalizeQrImage(text(qrRec.base64)) ||
    normalizeQrImage(text(qrRec.qrCode)) ||
    normalizeQrImage(text(qrRec.qr));
  const rawStatus = text(nested.status) || text(outer.status) || text(nested.state) || text(outer.state);
  const status = normalizeEvolutionState(rawStatus);
  return {
    id: text(nested.instanceName) || text(nested.name) || text(outer.instanceName) || instanceName,
    name: text(nested.profileName) || text(nested.name) || text(outer.name) || instanceName,
    status: status === "UNKNOWN" ? "CONNECTING" : status,
    phone: phoneFromRecord(nested) || phoneFromRecord(outer),
    lastError: text(nested.error) || text(outer.error) || null,
    lastSeen: null,
    qrCode,
  };
}

export async function getEvolutionConnectionState(instanceName: string): Promise<EvolutionSession> {
  const payload = await evoRequest<unknown>(
    `/instance/connectionState/${encodeURIComponent(instanceName)}`,
    { timeoutMs: 20_000 },
  );
  const outer = asRecord(payload) ?? {};
  const rec = asRecord(outer.instance) ?? outer;
  return {
    id: text(rec.instanceName) || text(rec.name) || instanceName,
    name: text(rec.profileName) || text(rec.name) || instanceName,
    status: normalizeEvolutionState(rec.state ?? rec.status ?? rec.connectionStatus),
    phone: phoneFromRecord(rec),
    lastError: text(rec.error) || text(rec.lastError) || null,
    lastSeen: null,
  };
}

export type EvolutionConnectResult = {
  status: WhatsAppSessionState;
  qrCode: string | null;
  pairingCode: string | null;
  code: string | null;
  count: number | null;
};

async function connectEvolution(instanceName: string, phoneDigits?: string): Promise<EvolutionConnectResult> {
  const query = phoneDigits ? `?number=${encodeURIComponent(phoneDigits)}` : "";
  const payload = await evoRequest<unknown>(
    `/instance/connect/${encodeURIComponent(instanceName)}${query}`,
    { timeoutMs: 30_000 },
  );
  const outer = asRecord(payload) ?? {};
  const nested = asRecord(outer.instance) ?? {};
  const qrRec = asRecord(outer.qrcode) ?? asRecord(outer.qr) ?? outer;
  const qrCode =
    normalizeQrImage(text(qrRec.base64)) ||
    normalizeQrImage(text(qrRec.qrCode)) ||
    normalizeQrImage(text(qrRec.qr)) ||
    normalizeQrImage(text(outer.base64));
  const pairingCode = text(outer.pairingCode) || text(qrRec.pairingCode) || null;
  const code = text(outer.code) || text(qrRec.code) || null;
  const stateRaw = text(nested.state) || text(outer.state) || text(nested.status) || text(outer.status);
  let status = normalizeEvolutionState(stateRaw);
  if (status === "CONNECTED") {
    // déjà connectée
  } else if (qrCode || code) {
    status = "QR_READY";
  } else if (pairingCode) {
    status = "CONNECTING";
  } else if (status === "UNKNOWN") {
    status = "CONNECTING";
  }
  const countRaw = outer.count ?? qrRec.count;
  const count =
    typeof countRaw === "number" && Number.isFinite(countRaw)
      ? countRaw
      : typeof countRaw === "string" && Number.isFinite(Number(countRaw))
        ? Number(countRaw)
        : null;
  return { status, qrCode, pairingCode, code, count };
}

export async function getEvolutionQr(instanceName: string): Promise<EvolutionConnectResult> {
  return connectEvolution(instanceName);
}

export async function requestEvolutionPairingCode(
  instanceName: string,
  phoneDigits: string,
): Promise<{ pairingCode: string; status: WhatsAppSessionState }> {
  const result = await connectEvolution(instanceName, phoneDigits);
  return { pairingCode: result.pairingCode ?? "", status: result.status };
}

export async function setEvolutionWebhook(instanceName: string): Promise<void> {
  const url = getEvolutionWebhookUrl();
  if (!url) {
    throw new WhatsAppError(EVOLUTION_CONFIG_MESSAGE);
  }
  await evoRequest<unknown>(`/webhook/set/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: {
      webhook: {
        enabled: true,
        url,
        events: ["MESSAGES_UPSERT", "CONNECTION_UPDATE"],
        byEvents: false,
        base64: false,
      },
    },
    timeoutMs: 20_000,
  });
}

export async function listEvolutionInstances(): Promise<EvolutionSession[]> {
  const payload = await evoRequest<unknown>("/instance/fetchInstances");
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(asRecord(payload)?.instances)
      ? (asRecord(payload)?.instances as unknown[])
      : [];
  const result: EvolutionSession[] = [];
  for (const raw of list) {
    const rec = asRecord(raw);
    if (!rec) continue;
    const name = text(rec.name) || text(rec.instanceName) || text(asRecord(rec.instance)?.instanceName);
    if (!name) continue;
    result.push({
      id: name,
      name: text(rec.profileName) || name,
      status: normalizeEvolutionState(rec.connectionStatus ?? rec.state ?? rec.status),
      phone: phoneFromRecord(rec),
      lastError: text(rec.error) || null,
      lastSeen: null,
    });
  }
  return result;
}

export async function checkEvolutionApi(): Promise<{ ok: true; instances: number }> {
  const instances = await listEvolutionInstances();
  return { ok: true, instances: instances.length };
}

function evolutionNumber(to: string): string {
  const value = to.trim();
  if (value.endsWith("@s.whatsapp.net") || value.endsWith("@c.us")) {
    return (value.split("@")[0] ?? "").replace(/\D/g, "");
  }
  if (value.includes("@")) return value;
  return value.replace(/\D/g, "");
}

/**
 * Comportement humain de l'instance Evolution (anti-blocage WhatsApp) :
 * toujours en ligne, messages entrants marqués comme lus, groupes ignorés.
 * Appliqué une seule fois par processus puis mémorisé côté Evolution.
 */
const behaviorConfigured = new Map<string, Promise<void>>();

export async function ensureEvolutionBehaviorSettings(instanceName: string): Promise<void> {
  if (!instanceName) return;
  const existing = behaviorConfigured.get(instanceName);
  if (existing) return existing;
  const promise = evoRequest<unknown>(`/settings/set/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: {
      rejectCall: false,
      msgCall: "",
      groupsIgnore: true,
      alwaysOnline: true,
      readMessages: true,
      readStatus: false,
      syncFullHistory: false,
    },
    timeoutMs: 15_000,
  })
    .then(() => undefined)
    .catch((error) => {
      behaviorConfigured.delete(instanceName);
      throw error;
    });
  behaviorConfigured.set(instanceName, promise);
  return promise;
}

export type EvolutionPresence = "available" | "unavailable" | "composing" | "recording" | "paused";

/** Met à jour la présence (en ligne, en train d'écrire, etc.) pour un contact. */
export async function sendEvolutionPresence(
  instanceName: string,
  to: string,
  presence: EvolutionPresence,
): Promise<void> {
  await evoRequest<unknown>(`/chat/sendPresence/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: { number: evolutionNumber(to), presence },
    timeoutMs: 8_000,
  });
}

/** Marque un message entrant comme lu (coche bleue côté prospect). */
export async function markEvolutionMessageRead(
  instanceName: string,
  input: { remoteJid: string; id: string; fromMe?: boolean },
): Promise<void> {
  if (!instanceName || !input.remoteJid || !input.id) return;
  await evoRequest<unknown>(`/chat/markMessageAsRead/${encodeURIComponent(instanceName)}`, {
    method: "POST",
    body: {
      readMessages: [
        {
          remoteJid: input.remoteJid,
          fromMe: input.fromMe ?? false,
          id: input.id,
        },
      ],
    },
    timeoutMs: 8_000,
  });
}

export async function sendEvolutionText(
  instanceName: string,
  to: string,
  message: string,
  options: { typingMs?: number } = {},
): Promise<{ id: string }> {
  const typingMs = Math.max(0, Math.min(4000, options.typingMs ?? 0));
  await ensureEvolutionBehaviorSettings(instanceName).catch(() => undefined);
  if (typingMs > 0) {
    await sendEvolutionPresence(instanceName, to, "composing").catch(() => undefined);
  }
  try {
    const payload = await evoRequest<unknown>(`/message/sendText/${encodeURIComponent(instanceName)}`, {
      method: "POST",
      body: {
        number: evolutionNumber(to),
        text: message,
        ...(typingMs > 0 ? { delay: typingMs } : {}),
      },
      timeoutMs: 45_000 + typingMs,
    });
    const outer = asRecord(payload) ?? {};
    const key = asRecord(outer.key) ?? asRecord(asRecord(outer.message)?.key) ?? {};
    return { id: text(key.id) || text(outer.id) };
  } finally {
    if (typingMs > 0) {
      await sendEvolutionPresence(instanceName, to, "paused").catch(() => undefined);
    }
  }
}

/** Déconnecte puis supprime l'instance. Les erreurs 404 sont tolérées. */
export async function deleteEvolutionInstance(instanceName: string): Promise<void> {
  try {
    await evoRequest<unknown>(`/instance/logout/${encodeURIComponent(instanceName)}`, {
      method: "DELETE",
      timeoutMs: 20_000,
    });
  } catch (error) {
    if (!(error instanceof WhatsAppError && (error.status === 400 || error.status === 404))) {
      // On tente quand même la suppression de l'instance.
    }
  }
  try {
    await evoRequest<unknown>(`/instance/delete/${encodeURIComponent(instanceName)}`, {
      method: "DELETE",
      timeoutMs: 20_000,
    });
  } catch (error) {
    if (!(error instanceof WhatsAppError && error.status === 404)) throw error;
  }
}

/* ------------------------------- Webhook ---------------------------------- */

export type EvolutionWebhookEvent = {
  event: string;
  instance: string;
  data: Record<string, unknown>;
};

function normalizeEventName(raw: unknown): string {
  return text(raw).trim().toLowerCase().replace(/_/g, ".");
}

function eventInstance(rec: Record<string, unknown>): string {
  const data = asRecord(rec.data);
  const nested = asRecord(data?.instance);
  return (
    text(rec.instance) ||
    text(data?.instance) ||
    text(data?.instanceName) ||
    text(nested?.instanceName) ||
    text(nested?.name)
  );
}

/** Normalise un corps webhook Evolution (objet ou tableau, data unique ou multiple). */
export function parseEvolutionWebhookPayload(payload: unknown): EvolutionWebhookEvent[] {
  const roots = Array.isArray(payload) ? payload : [payload];
  const out: EvolutionWebhookEvent[] = [];
  for (const root of roots) {
    const rec = asRecord(root);
    if (!rec) continue;
    const event = normalizeEventName(rec.event ?? rec.type);
    const instance = eventInstance(rec);
    const rawData = rec.data;
    const dataItems = Array.isArray(rawData) ? rawData : [rawData];
    for (const rawItem of dataItems) {
      const data = asRecord(rawItem);
      if (!data) continue;
      out.push({ event, instance: instance || text(data.instance), data });
    }
  }
  return out;
}

function parseTimestamp(raw: unknown): number | null {
  const value =
    typeof raw === "number"
      ? raw
      : typeof raw === "string" && raw.trim() && Number.isFinite(Number(raw))
        ? Number(raw)
        : null;
  if (value === null || !Number.isFinite(value) || value <= 0) return null;
  return value > 1e12 ? Math.floor(value / 1000) : Math.floor(value);
}

function extractMessageText(message: Record<string, unknown>): { type: string; content: string } {
  const conversation = text(message.conversation);
  if (conversation) return { type: "conversation", content: conversation };
  const extended = asRecord(message.extendedTextMessage);
  if (extended && text(extended.text)) {
    return { type: "extendedTextMessage", content: text(extended.text) };
  }
  const buttons = asRecord(message.buttonsResponseMessage);
  if (buttons && (text(buttons.selectedDisplayText) || text(buttons.selectedButtonId))) {
    return {
      type: "buttonsResponseMessage",
      content: text(buttons.selectedDisplayText) || text(buttons.selectedButtonId),
    };
  }
  const list = asRecord(message.listResponseMessage);
  if (list && (text(list.title) || text(list.description))) {
    return {
      type: "listResponseMessage",
      content: text(list.title) || text(list.description),
    };
  }
  const firstKey = Object.keys(message).find((key) => asRecord(message[key]) !== null);
  return { type: firstKey ?? "unknown", content: "" };
}

export function evolutionIncomingFromWebhook(event: EvolutionWebhookEvent): WaaIncomingMessage | null {
  if (event.event !== "messages.upsert") return null;
  const data = event.data;
  const key = asRecord(data.key) ?? {};
  const remoteJid =
    text(key.remoteJid) || text(key.remoteJidAlt) || text(data.remoteJid) || text(data.from);
  if (!remoteJid) return null;
  const altJid = text(key.remoteJidAlt) || text(data.remoteJidAlt);
  const message = asRecord(data.message) ?? {};
  const extracted = extractMessageText(message);
  const messageType = text(data.messageType) || extracted.type;
  const fromMe = Boolean(key.fromMe ?? data.fromMe);
  const chatType = remoteJid.endsWith("@g.us")
    ? "group"
    : remoteJid.endsWith("@broadcast") || remoteJid === "status@broadcast" || remoteJid.endsWith("@newsletter")
      ? "broadcast"
      : "individual";
  const fromPhone = altJid || (remoteJid.endsWith("@s.whatsapp.net") ? remoteJid : "");
  const eventId = text(key.id) || text(data.id) || "";
  const pushName = text(data.pushName) || text(key.participantPn) || "";
  return {
    eventId,
    sessionId: event.instance,
    chatId: remoteJid,
    from: remoteJid,
    fromPhone,
    fromMe,
    type: messageType,
    content: extracted.content,
    pushName,
    messageTimestamp: parseTimestamp(data.messageTimestamp),
    receivedAt: null,
    chatType,
  };
}

export function evolutionConnectionFromWebhook(event: EvolutionWebhookEvent): {
  state: WhatsAppSessionState;
  phone: string;
  error: string | null;
} | null {
  if (event.event !== "connection.update" && event.event !== "qrcode.updated") return null;
  const data = event.data;
  const rawState = data.state ?? data.status ?? data.connection;
  const state =
    event.event === "qrcode.updated" ? "QR_READY" : normalizeEvolutionState(rawState);
  const phone = phoneFromRecord(data);
  const reason = text(data.statusReason) || text(data.reason) || text(data.error);
  return {
    state,
    phone,
    error: state === "ERROR" || (state === "DISCONNECTED" && reason) ? reason || "Connexion WhatsApp perdue." : null,
  };
}
