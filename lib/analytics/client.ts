/**
 * Helpers de suivi côté navigateur (first-party, sans dépendance externe).
 * Le suivi ne démarre qu'après consentement explicite de l'utilisateur.
 */

export const CONSENT_COOKIE = "afrilead_consent";
export const VID_COOKIE = "afrilead_vid";
export const SID_COOKIE = "afrilead_sid";
export const NOTRACK_COOKIE = "afrilead_notrack";

const THIRTEEN_MONTHS = 60 * 60 * 24 * 395;
const SESSION_TTL = 60 * 30;

export function getCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const prefix = `${name}=`;
  for (const part of document.cookie.split(";")) {
    const trimmed = part.trim();
    if (trimmed.startsWith(prefix)) {
      try {
        return decodeURIComponent(trimmed.slice(prefix.length));
      } catch {
        return trimmed.slice(prefix.length);
      }
    }
  }
  return null;
}

export function setCookie(name: string, value: string, maxAgeSeconds: number): void {
  if (typeof document === "undefined") return;
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAgeSeconds}; SameSite=Lax${secure}`;
}

function randomId(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    // repli ci-dessous
  }
  let result = "";
  for (let i = 0; i < 4; i += 1) {
    result += Math.random().toString(36).slice(2, 10);
  }
  return result.slice(0, 32);
}

export function isTrackingDisabled(): boolean {
  return getCookie(NOTRACK_COOKIE) === "1";
}

export function getConsent(): "granted" | "denied" | null {
  const value = getCookie(CONSENT_COOKIE);
  return value === "granted" || value === "denied" ? value : null;
}

export function setConsent(value: "granted" | "denied"): void {
  setCookie(CONSENT_COOKIE, value, THIRTEEN_MONTHS);
}

export function disableTrackingForBrowser(): void {
  setCookie(NOTRACK_COOKIE, "1", THIRTEEN_MONTHS);
  setCookie(CONSENT_COOKIE, "denied", THIRTEEN_MONTHS);
}

export function ensureVisitorId(): string {
  const existing = getCookie(VID_COOKIE);
  if (existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)) return existing;
  const created = randomId();
  setCookie(VID_COOKIE, created, THIRTEEN_MONTHS);
  return created;
}

export function ensureSessionId(): string {
  const existing = getCookie(SID_COOKIE);
  if (existing && /^[A-Za-z0-9_-]{8,80}$/.test(existing)) {
    setCookie(SID_COOKIE, existing, SESSION_TTL);
    return existing;
  }
  const created = randomId();
  setCookie(SID_COOKIE, created, SESSION_TTL);
  return created;
}

function screenLabel(): string {
  if (typeof window === "undefined") return "";
  return `${window.innerWidth}x${window.innerHeight}`;
}

export function buildClientEvent(name: string, path: string, extra: Record<string, unknown> = {}) {
  const params = typeof window !== "undefined" ? new URLSearchParams(window.location.search) : null;
  return {
    eventId: randomId(),
    name,
    path,
    visitorId: ensureVisitorId(),
    sessionId: ensureSessionId(),
    referrer: typeof document !== "undefined" ? document.referrer.slice(0, 1024) : "",
    utmSource: params?.get("utm_source") ?? "",
    utmMedium: params?.get("utm_medium") ?? "",
    utmCampaign: params?.get("utm_campaign") ?? "",
    timezone: (() => {
      try {
        return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
      } catch {
        return "";
      }
    })(),
    language: typeof navigator !== "undefined" ? navigator.language ?? "" : "",
    screen: screenLabel(),
    ...extra,
  };
}

export function sendClientEvents(events: unknown[]): void {
  if (typeof window === "undefined" || events.length === 0) return;
  const payload = JSON.stringify({ events });
  try {
    if (typeof navigator !== "undefined" && typeof navigator.sendBeacon === "function") {
      const blob = new Blob([payload], { type: "application/json" });
      if (navigator.sendBeacon("/api/track", blob)) return;
    }
  } catch {
    // repli fetch ci-dessous
  }
  try {
    void fetch("/api/track", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: payload,
      keepalive: true,
      cache: "no-store",
    }).catch(() => {});
  } catch {
    // silencieux : le suivi ne doit jamais casser l'application
  }
}

/** Envoie un événement personnalisé (uniquement si consentement accordé). */
export function trackClientEvent(name: string, properties: Record<string, unknown> = {}): void {
  if (typeof window === "undefined") return;
  if (isTrackingDisabled()) return;
  if (getConsent() !== "granted") return;
  const path = window.location.pathname || "/";
  sendClientEvents([buildClientEvent(name, path, { properties })]);
}
