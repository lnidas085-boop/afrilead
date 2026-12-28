import type {
  WhatsAppConversationStatus,
  WhatsAppSessionState,
  WhatsAppTemperature,
} from "@/lib/types";
import type { BadgeTone } from "@/components/ui";

export type FetchResult<T> = { ok: boolean; data?: T; error?: string };

export async function waFetch<T>(url: string, init?: RequestInit): Promise<FetchResult<T>> {
  try {
    const response = await fetch(url, {
      ...init,
      cache: "no-store",
      headers: init?.body ? { "Content-Type": "application/json", ...(init?.headers ?? {}) } : init?.headers,
    });
    let payload: unknown = null;
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
    if (!response.ok) {
      const error =
        payload &&
        typeof payload === "object" &&
        "error" in payload &&
        typeof (payload as { error?: unknown }).error === "string"
          ? (payload as { error: string }).error
          : `Erreur serveur (HTTP ${response.status}).`;
      return { ok: false, error };
    }
    return { ok: true, data: payload as T };
  } catch {
    return {
      ok: false,
      error: "Impossible de joindre le serveur local. Vérifiez que l'application tourne.",
    };
  }
}

export const SESSION_LABELS: Record<WhatsAppSessionState, string> = {
  UNKNOWN: "État inconnu",
  DISCONNECTED: "Déconnectée",
  CONNECTING: "Connexion en cours",
  QR_READY: "QR code en attente",
  CONNECTED: "Connectée",
  PAUSED: "En pause",
  ERROR: "Erreur",
};

export const SESSION_TONES: Record<WhatsAppSessionState, BadgeTone> = {
  UNKNOWN: "slate",
  DISCONNECTED: "slate",
  CONNECTING: "amber",
  QR_READY: "brand",
  CONNECTED: "emerald",
  PAUSED: "amber",
  ERROR: "rose",
};

export const CONVERSATION_TONES: Record<WhatsAppConversationStatus, BadgeTone> = {
  active: "brand",
  paused: "amber",
  needs_human: "rose",
  opted_out: "slate",
  closed: "slate",
};

export const TEMPERATURE_TONES: Record<WhatsAppTemperature, BadgeTone> = {
  cold: "slate",
  warm: "sky",
  hot: "rose",
};

export const ALERT_TONES: Record<"pending" | "sent" | "failed" | "skipped", BadgeTone> = {
  pending: "amber",
  sent: "emerald",
  failed: "rose",
  skipped: "slate",
};

export const ALERT_STATUS_LABELS: Record<"pending" | "sent" | "failed" | "skipped", string> = {
  pending: "En attente d'envoi",
  sent: "Envoyée au responsable",
  failed: "Échec d'envoi",
  skipped: "Non envoyée",
};

export const DAY_LABELS: Array<{ value: number; label: string }> = [
  { value: 1, label: "Lun" },
  { value: 2, label: "Mar" },
  { value: 3, label: "Mer" },
  { value: 4, label: "Jeu" },
  { value: 5, label: "Ven" },
  { value: 6, label: "Sam" },
  { value: 7, label: "Dim" },
];

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return new Intl.DateTimeFormat("fr-FR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatFullDateTime(iso: string | null | undefined, timeZone?: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    return new Intl.DateTimeFormat("fr-FR", {
      timeZone,
      weekday: "long",
      day: "numeric",
      month: "long",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(date);
  } catch {
    return formatDateTime(iso);
  }
}

export function displayPhone(phone: string): string {
  if (!phone) return "";
  if (phone.startsWith("lid:")) return "Numéro masqué (WhatsApp)";
  return "+" + phone;
}

export function hoursOptions(end = false): number[] {
  return end ? Array.from({ length: 24 }, (_, index) => index + 1) : Array.from({ length: 24 }, (_, index) => index);
}
