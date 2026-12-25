/**
 * Client HTTP minimal pour l'API WaaConnect (v1), côté serveur uniquement.
 * La clé WACONNECT_API_KEY n'est jamais journalisée ni renvoyée au navigateur.
 */

import type { WhatsAppSessionState } from "../types";

const DEFAULT_BASE_URL = "https://api.waaconnect.com/v1";

export class WhatsAppError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
    this.name = "WhatsAppError";
  }
}

export function getWaaConnectKey(): string {
  return (process.env.WACONNECT_API_KEY ?? "").trim();
}

export function isWaaConnectConfigured(): boolean {
  return getWaaConnectKey().length > 0;
}

function baseUrl(): string {
  return ((process.env.WACONNECT_BASE_URL ?? "").trim() || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

function cleanDetail(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, 180);
}

async function readErrorDetail(response: Response): Promise<string> {
  try {
    const raw = await response.text();
    if (!raw) return "";
    try {
      const payload = JSON.parse(raw) as { error?: { message?: unknown } | string; message?: unknown };
      // Le champ « message » contient le détail utile ; « error » est souvent un libellé générique.
      if (typeof payload.message === "string" && payload.message.trim()) {
        return cleanDetail(payload.message);
      }
      if (
        typeof payload.error === "object" &&
        payload.error !== null &&
        typeof payload.error.message === "string"
      ) {
        return cleanDetail(payload.error.message);
      }
      if (typeof payload.error === "string") return cleanDetail(payload.error);
    } catch {
      return cleanDetail(raw);
    }
  } catch {
    // ignore
  }
  return "";
}

function httpMessage(status: number, detail: string): string {
  if (status === 401) {
    return "Clé API WaaConnect manquante ou invalide. Vérifiez WACONNECT_API_KEY dans le fichier .env.local.";
  }
  if (status === 403) {
    return "La session WhatsApp n'appartient pas au compte associé à la clé API WaaConnect.";
  }
  if (status === 404) {
    return "Session ou ressource WaaConnect introuvable. Recréez la session si nécessaire.";
  }
  if (status === 429) {
    return "WaaConnect limite temporairement les requêtes. Nouvelle tentative dans quelques instants.";
  }
  if (status >= 500) {
    return "WaaConnect rencontre une erreur temporaire. Réessayez dans quelques instants.";
  }
  return `WaaConnect a refusé la requête (HTTP ${status})${detail ? " : " + detail : "."}`;
}

async function waRequest<T>(
  path: string,
  options: {
    method?: string;
    body?: unknown;
    timeoutMs?: number;
    unwrapData?: boolean;
  } = {},
): Promise<T> {
  const key = getWaaConnectKey();
  if (!key) {
    throw new WhatsAppError(
      "WaaConnect n'est pas configuré : ajoutez WACONNECT_API_KEY dans le fichier .env.local puis redémarrez l'application.",
    );
  }
  const timeoutMs = options.timeoutMs ?? 30_000;
  const headers: Record<string, string> = { "x-api-key": key, Accept: "application/json" };
  if (options.body !== undefined) headers["Content-Type"] = "application/json";

  let response: Response;
  try {
    response = await fetch(`${baseUrl()}${path}`, {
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
        `WaaConnect n'a pas répondu à temps (${Math.round(timeoutMs / 1000)} secondes). Réessayez.`,
      );
    }
    throw new WhatsAppError(
      "Impossible de joindre WaaConnect. Vérifiez votre connexion Internet et WACONNECT_BASE_URL.",
    );
  }

  let raw = "";
  try {
    raw = await response.text();
  } catch {
    raw = "";
  }

  if (!response.ok) {
    const detail = cleanDetail((() => {
      try {
        const parsed = JSON.parse(raw) as { error?: { message?: unknown } | string; message?: unknown };
        if (typeof parsed.message === "string" && parsed.message.trim()) return parsed.message;
        if (
          typeof parsed.error === "object" &&
          parsed.error !== null &&
          typeof parsed.error.message === "string"
        ) {
          return parsed.error.message;
        }
        if (typeof parsed.error === "string") return parsed.error;
      } catch {
        // ignore
      }
      return raw;
    })());
    throw new WhatsAppError(httpMessage(response.status, detail), response.status);
  }

  if (!raw) return {} as T;
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    throw new WhatsAppError("La réponse de WaaConnect est illisible.");
  }

  // Certaines routes renvoient { data: ... }, d'autres le corps directement.
  if (options.unwrapData !== false) {
    const record = payload as { data?: unknown } | null;
    if (record && typeof record === "object" && "data" in record && record.data !== undefined) {
      return record.data as T;
    }
  }
  return payload as T;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function text(value: unknown): string {
  return typeof value === "string" ? value : "";
}

const SESSION_STATES: ReadonlyArray<WhatsAppSessionState> = [
  "UNKNOWN",
  "DISCONNECTED",
  "CONNECTING",
  "QR_READY",
  "CONNECTED",
  "PAUSED",
  "ERROR",
];

export function normalizeSessionState(raw: unknown): WhatsAppSessionState {
  const value = text(raw).trim().toUpperCase();
  return (SESSION_STATES as readonly string[]).includes(value) ? (value as WhatsAppSessionState) : "UNKNOWN";
}

export type WaaSession = {
  id: string;
  name: string;
  status: WhatsAppSessionState;
  phone: string;
  lastError: string | null;
  lastSeen: string | null;
};

function normalizeSession(payload: unknown): WaaSession {
  const outer = asRecord(payload) ?? {};
  const nested = asRecord(outer.session);
  const rec = nested ?? outer;
  const rawPhone = text(rec.phone);
  return {
    id: text(rec.id),
    name: text(rec.sessionName) || text(rec.name),
    status: normalizeSessionState(rec.status),
    phone: rawPhone.replace(/@.*$/, ""),
    lastError: text(rec.lastError) || null,
    lastSeen: text(rec.lastSeen) || null,
  };
}

export type WaaAccount = { id: string; email: string };

export async function getWaaAccount(): Promise<WaaAccount> {
  const payload = await waRequest<unknown>("/accounts/me");
  const rec = asRecord(payload) ?? {};
  // Ne jamais exposer apiKey même côté serveur au-delà de ce client.
  return { id: text(rec.id), email: text(rec.email) };
}

export async function listWaaSessions(): Promise<WaaSession[]> {
  const payload = await waRequest<unknown>("/sessions");
  const list = Array.isArray(payload)
    ? payload
    : Array.isArray(asRecord(payload)?.sessions)
      ? (asRecord(payload)?.sessions as unknown[])
      : Array.isArray(asRecord(payload)?.items)
        ? (asRecord(payload)?.items as unknown[])
        : [];
  return list.map(normalizeSession).filter((session) => session.id.length > 0);
}

export async function createWaaSession(name: string): Promise<WaaSession> {
  const payload = await waRequest<unknown>("/sessions", {
    method: "POST",
    body: { name },
  });
  return normalizeSession(payload);
}

export async function getWaaSessionStatus(sessionId: string): Promise<WaaSession> {
  const payload = await waRequest<unknown>(`/sessions/${encodeURIComponent(sessionId)}/status`, {
    timeoutMs: 20_000,
  });
  return normalizeSession(payload);
}

export async function connectWaaSession(sessionId: string): Promise<WaaSession> {
  const payload = await waRequest<unknown>(`/sessions/${encodeURIComponent(sessionId)}/connect`, {
    method: "POST",
    timeoutMs: 30_000,
  });
  return normalizeSession(payload);
}

export async function deleteWaaSession(sessionId: string): Promise<void> {
  await waRequest<unknown>(`/sessions/${encodeURIComponent(sessionId)}`, {
    method: "DELETE",
    timeoutMs: 20_000,
  });
}

/** Génère un code de pairing à 8 caractères (alternative au scan du QR code). */
export async function requestWaaPairingCode(sessionId: string, phoneNumber: string): Promise<string> {
  const payload = await waRequest<unknown>(`/sessions/${encodeURIComponent(sessionId)}/pairing-code`, {
    method: "POST",
    body: { phoneNumber },
    timeoutMs: 30_000,
  });
  const rec = asRecord(payload) ?? {};
  return text(rec.pairingCode) || text(rec.code);
}

export type WaaQrCode = {
  status: WhatsAppSessionState;
  qrCode: string | null;
  hasQrCode: boolean;
};

export async function getWaaSessionQr(sessionId: string): Promise<WaaQrCode> {
  const payload = await waRequest<unknown>(`/sessions/${encodeURIComponent(sessionId)}/qrcode`, {
    timeoutMs: 20_000,
  });
  const outer = asRecord(payload) ?? {};
  const rec = asRecord(outer.session) ?? outer;
  const qr = text(rec.qrCode) || text(rec.qr) || text(rec.qrcode);
  return {
    status: normalizeSessionState(rec.status),
    qrCode: qr || null,
    hasQrCode: Boolean(rec.hasQrCode) || qr.length > 0,
  };
}

export async function sendWaaText(
  sessionId: string,
  to: string,
  message: string,
  options: { typingMs?: number } = {},
): Promise<{ id: string }> {
  const typingMs = Math.max(0, Math.min(4000, options.typingMs ?? 0));
  const payload = await waRequest<unknown>(`/sessions/${encodeURIComponent(sessionId)}/send`, {
    method: "POST",
    body: {
      to,
      message,
      ...(typingMs > 0 ? { typingMs } : {}),
    },
    timeoutMs: 45_000 + typingMs,
  });
  const rec = asRecord(payload) ?? {};
  return { id: text(rec.id) };
}

export type WaaIncomingMessage = {
  eventId: string;
  sessionId: string;
  chatId: string;
  from: string;
  fromPhone: string;
  fromMe: boolean;
  type: string;
  content: string;
  pushName: string;
  messageTimestamp: number | null;
  receivedAt: string | null;
  chatType: string;
};

export async function getWaaIncoming(
  sessionId: string,
  options: { limit?: number; waitMs?: number; consume?: boolean } = {},
): Promise<WaaIncomingMessage[]> {
  const limit = Math.max(1, Math.min(200, options.limit ?? 100));
  const waitMs = Math.max(0, Math.min(30_000, options.waitMs ?? 0));
  const consume = options.consume ?? true;
  const query = new URLSearchParams({
    limit: String(limit),
    waitMs: String(waitMs),
    consume: consume ? "true" : "false",
  });
  const payload = await waRequest<unknown>(
    `/sessions/${encodeURIComponent(sessionId)}/incoming?${query.toString()}`,
    { timeoutMs: waitMs + 15_000 },
  );
  const rec = asRecord(payload) ?? {};
  const items = Array.isArray(payload)
    ? payload
    : Array.isArray(rec.items)
      ? rec.items
      : Array.isArray(rec.messages)
        ? rec.messages
        : [];
  const out: WaaIncomingMessage[] = [];
  for (const raw of items) {
    const item = asRecord(raw);
    if (!item) continue;
    const content = text(item.content) || text(item.text) || text(item.caption);
    const type = text(item.type) || "conversation";
    out.push({
      eventId: String(item.eventId ?? item.id ?? ""),
      sessionId: text(item.sessionId) || sessionId,
      chatId: text(item.chatId) || text(item.from),
      from: text(item.from) || text(item.chatId),
      fromPhone: text(item.fromPhone),
      fromMe: Boolean(item.fromMe),
      type,
      content,
      pushName: text(item.pushName),
      messageTimestamp:
        typeof item.messageTimestamp === "number" && Number.isFinite(item.messageTimestamp)
          ? item.messageTimestamp
          : null,
      receivedAt: text(item.receivedAt) || null,
      chatType: text(item.chatType),
    });
  }
  return out;
}
